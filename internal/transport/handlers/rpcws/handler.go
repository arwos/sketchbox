/*
 *  Copyright (c) 2026 Mikhail Knyazhev <markus621@yandex.com>. All rights reserved.
 *  Use of this source code is governed by a GPL-3.0 license that can be found in the LICENSE file.
 */

package rpcws

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"strings"
	"sync"
	"time"
	"unicode/utf8"

	"github.com/coder/websocket"
	"go.osspkg.com/validate"

	"github.com/arwos/sketchbox/internal/app/sketch"
	"github.com/arwos/sketchbox/internal/services/documents"
)

const (
	EndpointPath            = "/api/rpc"
	maximumRPCMessageBytes  = 64 << 20
	websocketWriteTimeout   = 10 * time.Second
	pageSubscribeMethod     = "page/subscribe"
	pageUnsubscribeMethod   = "page/unsubscribe"
	pageSaveMethod          = "page/save"
	pageUndoMethod          = "page/undo"
	pageChangedNotification = "page/changed"
	mcpStateNotification    = "mcp/status_changed"
)

// MCPControl lets the local editor inspect and change the current MCP endpoint.
type MCPControl interface {
	IsEnabled() bool
	Enable() error
	Disable() bool
}

// Handler serves the UI JSON-RPC 2.0 channel and forwards persisted page events.
type Handler struct {
	controller     *sketch.Controller
	events         *sketch.EventHub
	mcp            MCPControl
	originPatterns []string

	mu          sync.Mutex
	connections map[*websocket.Conn]struct{}
	closed      bool
}

// NewHandler constructs a local UI WebSocket handler with an explicit Origin allowlist.
func NewHandler(controller *sketch.Controller, events *sketch.EventHub, mcp MCPControl, originPatterns []string) (*Handler, error) {
	if controller == nil {
		return nil, errors.New("page controller is required")
	}
	if events == nil {
		return nil, errors.New("page event hub is required")
	}
	return &Handler{
		controller:     controller,
		events:         events,
		mcp:            mcp,
		originPatterns: append([]string(nil), originPatterns...),
		connections:    make(map[*websocket.Conn]struct{}),
	}, nil
}

func (handler *Handler) ServeHTTP(writer http.ResponseWriter, request *http.Request) {
	if handler == nil {
		http.NotFound(writer, request)
		return
	}
	handler.mu.Lock()
	closed := handler.closed
	handler.mu.Unlock()
	if closed {
		http.Error(writer, "Sketchbox is shutting down", http.StatusServiceUnavailable)
		return
	}

	connection, err := websocket.Accept(writer, request, &websocket.AcceptOptions{
		OriginPatterns: handler.originPatterns,
	})
	if err != nil {
		return
	}
	if !handler.register(connection) {
		_ = connection.Close(websocket.StatusGoingAway, "Sketchbox is shutting down")
		return
	}
	defer handler.unregister(connection)

	connection.SetReadLimit(maximumRPCMessageBytes)
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	defer func() {
		_ = connection.Close(websocket.StatusNormalClosure, "connection closed")
	}()

	client := &rpcConnection{handler: handler, connection: connection, ctx: ctx, cancel: cancel}
	defer client.stopSubscription()
	for {
		messageType, message, err := connection.Read(ctx)
		if err != nil {
			return
		}
		if messageType != websocket.MessageText {
			_ = connection.Close(websocket.StatusUnsupportedData, "JSON-RPC messages must be text")
			return
		}
		if err := client.handle(message); err != nil {
			return
		}
	}
}

// Close prevents new connections and releases currently open WebSockets.
func (handler *Handler) Close() {
	if handler == nil {
		return
	}
	handler.mu.Lock()
	if handler.closed {
		handler.mu.Unlock()
		return
	}
	handler.closed = true
	connections := make([]*websocket.Conn, 0, len(handler.connections))
	for connection := range handler.connections {
		connections = append(connections, connection)
	}
	handler.mu.Unlock()
	for _, connection := range connections {
		_ = connection.Close(websocket.StatusGoingAway, "Sketchbox is shutting down")
	}
}

func (handler *Handler) register(connection *websocket.Conn) bool {
	handler.mu.Lock()
	defer handler.mu.Unlock()
	if handler.closed {
		return false
	}
	handler.connections[connection] = struct{}{}
	return true
}

func (handler *Handler) unregister(connection *websocket.Conn) {
	handler.mu.Lock()
	delete(handler.connections, connection)
	handler.mu.Unlock()
}

type rpcRequest struct {
	JSONRPC string          `json:"jsonrpc"`
	ID      json.RawMessage `json:"id"`
	Method  string          `json:"method"`
	Params  json.RawMessage `json:"params"`
}

type rpcResponse struct {
	JSONRPC string          `json:"jsonrpc"`
	ID      json.RawMessage `json:"id"`
	Result  any             `json:"result,omitempty"`
	Error   *rpcError       `json:"error,omitempty"`
}

type rpcNotification struct {
	JSONRPC string           `json:"jsonrpc"`
	Method  string           `json:"method"`
	Params  sketch.PageEvent `json:"params"`
}

type rpcError struct {
	Code    int    `json:"code"`
	Message string `json:"message"`
	Data    any    `json:"data,omitempty"`
}

var (
	rpcRequestValidatorOnce sync.Once
	rpcRequestValidator     *validate.Validator
	rpcRequestValidatorErr  error
)

type rpcConnection struct {
	handler    *Handler
	connection *websocket.Conn
	ctx        context.Context
	cancel     context.CancelFunc

	events      <-chan sketch.PageEvent
	unsubscribe func()
	eventCancel context.CancelFunc
}

func (client *rpcConnection) handle(message []byte) error {
	var request rpcRequest
	if err := json.Unmarshal(message, &request); err != nil {
		return client.writeError(nil, &rpcError{Code: -32700, Message: "Parse error"})
	}
	if err := validateRPCRequest(request); err != nil {
		return client.writeError(nil, &rpcError{Code: -32600, Message: "Invalid Request"})
	}

	result, rpcErr, afterResponse := client.dispatch(request)
	if request.ID != nil {
		if rpcErr != nil {
			if err := client.writeError(request.ID, rpcErr); err != nil {
				return err
			}
		} else if err := client.write(rpcResponse{JSONRPC: "2.0", ID: request.ID, Result: result}); err != nil {
			return err
		}
	}
	if afterResponse != nil {
		afterResponse()
	}
	return nil
}

func (client *rpcConnection) dispatch(request rpcRequest) (any, *rpcError, func()) {
	switch request.Method {
	case pageSubscribeMethod:
		return client.dispatchPageSubscribe(request.Params)
	case pageUnsubscribeMethod:
		return client.dispatchPageUnsubscribe(request.Params)
	case pageSaveMethod:
		return client.dispatchPageSave(request.Params)
	case pageUndoMethod:
		return client.dispatchPageUndo(request.Params)
	case "mcp/status":
		return client.dispatchMCPStatus(request.Params)
	case "mcp/enable":
		return client.dispatchMCPEnable(request.Params)
	case "mcp/disable":
		return client.dispatchMCPDisable(request.Params)
	default:
		return nil, &rpcError{Code: -32601, Message: "Method not found"}, nil
	}
}

func (client *rpcConnection) dispatchPageSubscribe(raw json.RawMessage) (any, *rpcError, func()) {
	var params struct {
		PageID string `json:"pageId"`
	}
	if err := decodeParams(raw, &params); err != nil {
		return nil, invalidParams(err), nil
	}
	if _, err := client.handler.controller.LoadPage(params.PageID); err != nil {
		return nil, pageReadError(err), nil
	}
	events, unsubscribe, err := client.handler.events.Subscribe(params.PageID)
	if err != nil {
		return nil, invalidParams(err), nil
	}
	page, err := client.handler.controller.LoadPage(params.PageID)
	if err != nil {
		unsubscribe()
		return nil, pageReadError(err), nil
	}
	history := client.handler.controller.History(params.PageID)
	client.stopSubscription()
	eventCtx, eventCancel := context.WithCancel(client.ctx)
	client.events = events
	client.unsubscribe = unsubscribe
	client.eventCancel = eventCancel
	result := map[string]any{
		"page":          page,
		"activity":      history.Activity,
		"undoAvailable": history.UndoAvailable,
		"mcpEnabled":    client.mcpEnabled(),
	}
	return result, nil, func() { go client.forwardEvents(eventCtx, events) }
}

func (client *rpcConnection) dispatchPageUnsubscribe(raw json.RawMessage) (any, *rpcError, func()) {
	if err := decodeParams(raw, &struct{}{}); err != nil {
		return nil, invalidParams(err), nil
	}
	client.stopSubscription()
	return map[string]any{"unsubscribed": true}, nil, nil
}

func (client *rpcConnection) dispatchPageSave(raw json.RawMessage) (any, *rpcError, func()) {
	var params struct {
		Page documents.Page `json:"page"`
	}
	if err := decodeParams(raw, &params); err != nil {
		return nil, invalidParams(err), nil
	}
	page, err := client.handler.controller.SavePageFrom(params.Page.ID, params.Page, "ui")
	if errors.Is(err, documents.ErrRevisionConflict) {
		current, loadErr := client.handler.controller.LoadPage(params.Page.ID)
		if loadErr != nil {
			return nil, pageReadError(loadErr), nil
		}
		history := client.handler.controller.History(params.Page.ID)
		return nil, &rpcError{
			Code:    -32009,
			Message: "Страница уже изменена. Загружена актуальная версия; повторите действие.",
			Data: map[string]any{
				"currentRevision": current.Revision,
				"page":            current,
				"activity":        history.Activity,
				"undoAvailable":   history.UndoAvailable,
			},
		}, nil
	}
	indexStale := errors.Is(err, documents.ErrIndexSyncAfterSave)
	if err != nil && !indexStale {
		return nil, savePageError(err), nil
	}
	history := client.handler.controller.History(page.ID)
	return map[string]any{"page": page, "indexStale": indexStale, "undoAvailable": history.UndoAvailable}, nil, nil
}

func (client *rpcConnection) dispatchPageUndo(raw json.RawMessage) (any, *rpcError, func()) {
	var params struct {
		PageID           string `json:"pageId"`
		ExpectedRevision uint64 `json:"expectedRevision"`
	}
	if err := decodeParams(raw, &params); err != nil {
		return nil, invalidParams(err), nil
	}
	if _, err := client.handler.controller.LoadPage(params.PageID); err != nil {
		return nil, pageReadError(err), nil
	}
	page, history, err := client.handler.controller.UndoPage(params.PageID, params.ExpectedRevision)
	if errors.Is(err, documents.ErrRevisionConflict) {
		current, loadErr := client.handler.controller.LoadPage(params.PageID)
		if loadErr != nil {
			return nil, pageReadError(loadErr), nil
		}
		currentHistory := client.handler.controller.History(params.PageID)
		return nil, &rpcError{
			Code:    -32009,
			Message: "Страница уже изменилась. Загружена актуальная версия; Undo не выполнен.",
			Data: map[string]any{
				"currentRevision": current.Revision,
				"page":            current,
				"activity":        currentHistory.Activity,
				"undoAvailable":   currentHistory.UndoAvailable,
			},
		}, nil
	}
	if errors.Is(err, sketch.ErrUndoUnavailable) {
		return nil, &rpcError{Code: -32010, Message: "Для этой страницы нет доступного Undo."}, nil
	}
	indexStale := errors.Is(err, documents.ErrIndexSyncAfterSave)
	if err != nil && !indexStale {
		return nil, savePageError(err), nil
	}
	return map[string]any{"page": page, "indexStale": indexStale, "activity": history.Activity, "undoAvailable": history.UndoAvailable}, nil, nil
}

func (client *rpcConnection) dispatchMCPStatus(raw json.RawMessage) (any, *rpcError, func()) {
	if err := decodeParams(raw, &struct{}{}); err != nil {
		return nil, invalidParams(err), nil
	}
	return map[string]any{"enabled": client.mcpEnabled()}, nil, nil
}

func (client *rpcConnection) dispatchMCPEnable(raw json.RawMessage) (any, *rpcError, func()) {
	if err := decodeParams(raw, &struct{}{}); err != nil {
		return nil, invalidParams(err), nil
	}
	if client.handler.mcp == nil {
		return nil, &rpcError{Code: -32000, Message: "Управление MCP недоступно."}, nil
	}
	if err := client.handler.mcp.Enable(); err != nil {
		return nil, &rpcError{Code: -32000, Message: fmt.Sprintf("Не удалось включить MCP: %v", err)}, nil
	}
	return map[string]any{"enabled": client.mcpEnabled()}, nil, nil
}

func (client *rpcConnection) dispatchMCPDisable(raw json.RawMessage) (any, *rpcError, func()) {
	if err := decodeParams(raw, &struct{}{}); err != nil {
		return nil, invalidParams(err), nil
	}
	if client.handler.mcp != nil {
		client.handler.mcp.Disable()
	}
	return map[string]any{"enabled": client.mcpEnabled()}, nil, nil
}

func decodeParams(raw json.RawMessage, destination any) error {
	if len(raw) == 0 || string(raw) == "null" {
		return errors.New("params must be an object")
	}
	decoder := json.NewDecoder(bytes.NewReader(raw))
	decoder.DisallowUnknownFields()
	if err := decoder.Decode(destination); err != nil {
		return fmt.Errorf("invalid params: %w", err)
	}
	var extra any
	if err := decoder.Decode(&extra); err != io.EOF {
		if err == nil {
			return errors.New("unexpected data after params")
		}
		return fmt.Errorf("invalid params: %w", err)
	}
	return nil
}

func validRequestID(raw json.RawMessage) bool {
	var value any
	decoder := json.NewDecoder(bytes.NewReader(raw))
	decoder.UseNumber()
	if err := decoder.Decode(&value); err != nil {
		return false
	}
	switch value.(type) {
	case string, json.Number:
		return true
	default:
		return false
	}
}

func validateRPCRequest(request rpcRequest) error {
	rpcRequestValidatorOnce.Do(func() {
		validator := validate.New()
		rpcRequestValidatorErr = validator.Register(validate.Rule{
			Name: "jsonrpc-request",
			Handle: validate.HandlerFunc(func(_ context.Context, value any, _ ...any) error {
				request, ok := value.(rpcRequest)
				if !ok {
					return fmt.Errorf("expected JSON-RPC request, got %T", value)
				}
				if request.JSONRPC != "2.0" {
					return errors.New("jsonrpc must be 2.0")
				}
				if !utf8.ValidString(request.Method) || request.Method == "" || strings.TrimSpace(request.Method) != request.Method {
					return errors.New("method must be a nonblank UTF-8 string without surrounding whitespace")
				}
				if request.ID != nil && !validRequestID(request.ID) {
					return errors.New("id must be a string or number")
				}
				return nil
			}),
		})
		if rpcRequestValidatorErr == nil {
			rpcRequestValidator = validator
		}
	})
	if rpcRequestValidatorErr != nil {
		return fmt.Errorf("initialize JSON-RPC validator: %w", rpcRequestValidatorErr)
	}
	return rpcRequestValidator.Validate(context.Background(), func(callback validate.Callback) {
		callback.Require("jsonrpc-request", request)
	})
}

func invalidParams(err error) *rpcError {
	return &rpcError{Code: -32602, Message: "Invalid params: " + err.Error()}
}

func pageReadError(err error) *rpcError {
	if errors.Is(err, os.ErrNotExist) {
		return &rpcError{Code: -32004, Message: "Страница не найдена."}
	}
	return &rpcError{Code: -32602, Message: "Invalid page ID: " + err.Error()}
}

func savePageError(err error) *rpcError {
	switch {
	case errors.Is(err, sketch.ErrPageIDMismatch), errors.Is(err, sketch.ErrInvalidPage), errors.Is(err, sketch.ErrInvalidMutation):
		return &rpcError{Code: -32602, Message: "Страница не прошла проверку: " + err.Error()}
	case errors.Is(err, os.ErrNotExist):
		return &rpcError{Code: -32004, Message: "Страница не найдена."}
	default:
		return &rpcError{Code: -32603, Message: "Не удалось сохранить страницу."}
	}
}

func (client *rpcConnection) forwardEvents(ctx context.Context, events <-chan sketch.PageEvent) {
	for {
		select {
		case <-ctx.Done():
			return
		case event, ok := <-events:
			if !ok {
				if ctx.Err() != nil {
					return
				}
				client.cancel()
				_ = client.connection.Close(websocket.StatusGoingAway, "event stream closed; reconnect to reload the page")
				return
			}
			notification := rpcNotification{JSONRPC: "2.0", Method: pageChangedNotification, Params: event}
			if event.Type == "mcp.status.changed" {
				notification.Method = mcpStateNotification
				notification.Params = event
			}
			if err := client.write(notification); err != nil {
				client.cancel()
				_ = client.connection.Close(websocket.StatusInternalError, "could not send document event")
				return
			}
		}
	}
}

func (client *rpcConnection) mcpEnabled() bool {
	return client.handler.mcp != nil && client.handler.mcp.IsEnabled()
}

func (client *rpcConnection) stopSubscription() {
	if client.eventCancel != nil {
		client.eventCancel()
		client.eventCancel = nil
	}
	if client.unsubscribe != nil {
		client.unsubscribe()
		client.unsubscribe = nil
	}
	client.events = nil
}

func (client *rpcConnection) writeError(id json.RawMessage, rpcErr *rpcError) error {
	if len(id) == 0 {
		id = json.RawMessage("null")
	}
	return client.write(rpcResponse{JSONRPC: "2.0", ID: id, Error: rpcErr})
}

func (client *rpcConnection) write(value any) error {
	encoded, err := json.Marshal(value)
	if err != nil {
		return fmt.Errorf("encode JSON-RPC response: %w", err)
	}
	ctx, cancel := context.WithTimeout(client.ctx, websocketWriteTimeout)
	defer cancel()
	return client.connection.Write(ctx, websocket.MessageText, encoded)
}
