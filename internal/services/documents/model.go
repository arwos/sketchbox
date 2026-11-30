/*
 *  Copyright (c) 2026 Mikhail Knyazhev <markus621@yandex.com>. All rights reserved.
 *  Use of this source code is governed by a GPL-3.0 license that can be found in the LICENSE file.
 */

package documents

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"math"
	"strings"
	"sync"
	"time"
	"unicode/utf8"

	"go.osspkg.com/validate"

	"github.com/arwos/sketchbox/internal/services/componentcatalog"
)

const CurrentSchemaVersion = 2

var (
	ErrMissingSchemaVersion = errors.New("document is missing schemaVersion")
	ErrInvalidDocument      = errors.New("invalid page document")
)

// UnsupportedSchemaVersionError reports the document version and the version
// this application can read.
type UnsupportedSchemaVersionError struct {
	Received  int
	Supported int
}

func (e *UnsupportedSchemaVersionError) Error() string {
	return fmt.Sprintf("unsupported schema version %d (supported version: %d)", e.Received, e.Supported)
}

// Page is the persisted, versioned source document for a composed page sketch.
type Page struct {
	SchemaVersion int       `json:"schemaVersion"`
	ID            string    `json:"id"`
	ProjectID     string    `json:"projectId"`
	Name          string    `json:"name"`
	CreatedAt     time.Time `json:"createdAt"`
	UpdatedAt     time.Time `json:"updatedAt"`
	Revision      uint64    `json:"revision"`
	Nodes         []Node    `json:"nodes"`
	migrated      bool
}

// Project stores the user-facing name and stable ID shared by its pages.
type Project struct {
	ID   string `json:"id"`
	Name string `json:"name"`
}

// Node is a component instance in the page tree. Component types are kept as
// strings so documents remain readable when the available catalog changes.
type Node struct {
	ID          string                     `json:"id"`
	Type        string                     `json:"type"`
	Props       map[string]json.RawMessage `json:"props,omitempty"`
	LegacyProps map[string]json.RawMessage `json:"legacyProps,omitempty"`
	Layout      Layout                     `json:"layout"`
	Slot        string                     `json:"slot,omitempty"`
	GroupType   string                     `json:"groupType,omitempty"`
	GroupID     string                     `json:"groupId,omitempty"`
	Groups      map[string][]NodeGroup     `json:"groups,omitempty"`
	Children    []Node                     `json:"children"`
}

// NodeGroup is one instance of a repeatable component composition group.
type NodeGroup struct {
	ID string `json:"id"`
}

// DimensionUnit is relative to the node's parent, its font, or the active
// canvas, according to the selected unit.
type DimensionUnit string

const (
	UnitPercent DimensionUnit = "%"
	UnitEM      DimensionUnit = "em"
	UnitVW      DimensionUnit = "vw"
	UnitVH      DimensionUnit = "vh"
)

type Dimension struct {
	Value float64       `json:"value"`
	Unit  DimensionUnit `json:"unit"`
}

type FlowDirection string

const (
	FlowRow    FlowDirection = "row"
	FlowColumn FlowDirection = "column"
)

type Alignment string

const (
	AlignStart   Alignment = "start"
	AlignCenter  Alignment = "center"
	AlignEnd     Alignment = "end"
	AlignStretch Alignment = "stretch"
)

type JustifyContent string

const (
	JustifyStart        JustifyContent = "start"
	JustifyCenter       JustifyContent = "center"
	JustifyEnd          JustifyContent = "end"
	JustifySpaceBetween JustifyContent = "space-between"
	JustifySpaceAround  JustifyContent = "space-around"
	JustifySpaceEvenly  JustifyContent = "space-evenly"
)

type Insets struct {
	Top    Dimension `json:"top"`
	Right  Dimension `json:"right"`
	Bottom Dimension `json:"bottom"`
	Left   Dimension `json:"left"`
}

// Layout describes explicit size overrides and Flex/Grid spacing.
type Layout struct {
	Width          *Dimension     `json:"width,omitempty"`
	Height         *Dimension     `json:"height,omitempty"`
	Direction      FlowDirection  `json:"direction,omitempty"`
	Gap            *Dimension     `json:"gap,omitempty"`
	Padding        *Insets        `json:"padding,omitempty"`
	AlignItems     Alignment      `json:"alignItems,omitempty"`
	JustifyContent JustifyContent `json:"justifyContent,omitempty"`
}

var (
	validatorOnce sync.Once
	pageValidator *validate.Validator
	validatorErr  error
)

func getValidator() (*validate.Validator, error) {
	validatorOnce.Do(func() {
		v := validate.New()
		validatorErr = v.Register(
			validate.Rule{Name: "page-document", Handle: validate.HandlerFunc(func(ctx context.Context, value any, _ ...any) error {
				page, ok := value.(Page)
				if !ok {
					return fmt.Errorf("expected Page, got %T", value)
				}
				return validatePage(ctx, v, page)
			})},
			validate.Rule{Name: "schema-version", Handle: validate.HandlerFunc(validateSchemaVersion)},
			validate.Rule{Name: "nonblank-string", Handle: validate.HandlerFunc(validateNonblankString)},
			validate.Rule{Name: "project-name", Handle: validate.HandlerFunc(validateProjectName)},
			validate.Rule{Name: "revision", Handle: validate.HandlerFunc(validateRevision)},
			validate.Rule{Name: "timestamp", Handle: validate.HandlerFunc(validateTimestamp)},
			validate.Rule{Name: "timestamp-order", Handle: validate.HandlerFunc(validateTimestampOrder)},
			validate.Rule{Name: "revision-update", Handle: validate.HandlerFunc(validateRevisionUpdate)},
			validate.Rule{Name: "document-size", Handle: validate.HandlerFunc(validateDocumentSize)},
			validate.Rule{Name: "search-query-size", Handle: validate.HandlerFunc(validateSearchQuerySize)},
			validate.Rule{Name: "node", Handle: validate.HandlerFunc(func(ctx context.Context, value any, opts ...any) error {
				input, ok := value.(nodeValidation)
				if !ok {
					return fmt.Errorf("expected node validation input, got %T", value)
				}
				return validateNode(ctx, v, input)
			})},
			validate.Rule{Name: "node-id", Handle: validate.HandlerFunc(validateUniqueNodeID)},
			validate.Rule{Name: "node-props", Handle: validate.HandlerFunc(validateProps)},
			validate.Rule{Name: "node-layout", Handle: validate.HandlerFunc(func(ctx context.Context, value any, opts ...any) error {
				input, ok := value.(layoutValidation)
				if !ok {
					return fmt.Errorf("expected layout validation input, got %T", value)
				}
				return validateLayout(ctx, v, input)
			})},
			validate.Rule{Name: "dimension", Handle: validate.HandlerFunc(validateDimension)},
		)
		pageValidator = v
	})
	return pageValidator, validatorErr
}

func (p Project) Validate() error {
	v, err := getValidator()
	if err != nil {
		return fmt.Errorf("initialize project validator: %w", err)
	}
	for path, value := range map[string]string{"id": p.ID, "name": p.Name} {
		if err := require(context.Background(), v, "nonblank-string", value, path); err != nil {
			return err
		}
	}
	return require(context.Background(), v, "project-name", p.Name, "name")
}

func validateProjectName(_ context.Context, value any, _ ...any) error {
	name, ok := value.(string)
	if !ok {
		return fmt.Errorf("expected string project name, got %T", value)
	}
	if len([]rune(name)) > 120 {
		return errors.New("must contain at most 120 characters")
	}
	return nil
}

// Validate checks schema and tree invariants through go.osspkg.com/validate.
func (p Page) Validate() error {
	v, err := getValidator()
	if err != nil {
		return fmt.Errorf("initialize document validator: %w", err)
	}
	return v.Validate(context.Background(), func(c validate.Callback) {
		c.Require("page-document", p)
	})
}

func validatePage(ctx context.Context, v *validate.Validator, page Page) error {
	checks := []struct {
		path  string
		name  validate.Name
		value any
	}{
		{"schemaVersion", "schema-version", page.SchemaVersion},
		{"id", "nonblank-string", page.ID},
		{"name", "nonblank-string", page.Name},
		{"createdAt", "timestamp", page.CreatedAt},
		{"updatedAt", "timestamp", page.UpdatedAt},
		{"revision", "revision", page.Revision},
	}
	for _, check := range checks {
		if err := require(ctx, v, check.name, check.value, check.path); err != nil {
			return err
		}
	}
	if page.ProjectID != "" {
		if err := require(ctx, v, "nonblank-string", page.ProjectID, "projectId"); err != nil {
			return err
		}
	}
	if err := require(ctx, v, "timestamp-order", [2]time.Time{page.CreatedAt, page.UpdatedAt}, "updatedAt"); err != nil {
		return err
	}
	if page.Nodes == nil {
		return fmt.Errorf("nodes: %w: must be an array (use [] for an empty page)", ErrInvalidDocument)
	}
	seen := make(map[string]struct{})
	for i := range page.Nodes {
		path := fmt.Sprintf("nodes[%d]", i)
		if err := require(ctx, v, "node", nodeValidation{
			node:       page.Nodes[i],
			path:       path,
			parentNode: false,
			seenIDs:    seen,
		}, path); err != nil {
			return err
		}
	}
	return nil
}

func require(ctx context.Context, v *validate.Validator, name validate.Name, value any, path string) error {
	if err := v.Validate(ctx, func(c validate.Callback) { c.Require(name, value) }); err != nil {
		return fmt.Errorf("%s: %w", path, err)
	}
	return nil
}

func validateSchemaVersion(_ context.Context, value any, _ ...any) error {
	version, ok := value.(int)
	if !ok {
		return fmt.Errorf("expected integer schema version, got %T", value)
	}
	if version != CurrentSchemaVersion {
		return &UnsupportedSchemaVersionError{Received: version, Supported: CurrentSchemaVersion}
	}
	return nil
}

func validateNonblankString(_ context.Context, value any, _ ...any) error {
	text, ok := value.(string)
	if !ok {
		return fmt.Errorf("expected string, got %T", value)
	}
	if !utf8.ValidString(text) {
		return errors.New("must be valid UTF-8")
	}
	if text == "" || text != strings.TrimSpace(text) {
		return errors.New("must be non-empty and have no surrounding whitespace")
	}
	return nil
}

func validateRevision(_ context.Context, value any, _ ...any) error {
	revision, ok := value.(uint64)
	if !ok {
		return fmt.Errorf("expected uint64 revision, got %T", value)
	}
	if revision == 0 {
		return errors.New("must be at least 1")
	}
	return nil
}

func validateTimestamp(_ context.Context, value any, _ ...any) error {
	stamp, ok := value.(time.Time)
	if !ok {
		return fmt.Errorf("expected timestamp, got %T", value)
	}
	if stamp.IsZero() {
		return errors.New("must be set")
	}
	return nil
}

func validateTimestampOrder(_ context.Context, value any, _ ...any) error {
	timestamps, ok := value.([2]time.Time)
	if !ok {
		return fmt.Errorf("expected timestamp pair, got %T", value)
	}
	if timestamps[1].Before(timestamps[0]) {
		return errors.New("must not be earlier than createdAt")
	}
	return nil
}

type nodeValidation struct {
	node       Node
	path       string
	parentNode bool
	seenIDs    map[string]struct{}
}

func validateNode(ctx context.Context, v *validate.Validator, input nodeValidation) error {
	if err := require(ctx, v, "nonblank-string", input.node.ID, input.path+".id"); err != nil {
		return err
	}
	if err := require(ctx, v, "node-id", uniqueIDValidation{value: input.node.ID, seen: input.seenIDs}, input.path+".id"); err != nil {
		return err
	}
	if err := require(ctx, v, "nonblank-string", input.node.Type, input.path+".type"); err != nil {
		return err
	}
	if err := require(ctx, v, "node-props", input.node.Props, input.path+".props"); err != nil {
		return err
	}
	if input.node.LegacyProps != nil {
		if err := require(ctx, v, "node-props", input.node.LegacyProps, input.path+".legacyProps"); err != nil {
			return err
		}
	}
	if err := require(ctx, v, "node-layout", layoutValidation{layout: input.node.Layout, path: input.path + ".layout"}, input.path+".layout"); err != nil {
		return err
	}
	if input.parentNode && input.node.Slot == "" {
		return fmt.Errorf("%s.slot: required for child nodes", input.path)
	}
	if !input.parentNode && (input.node.Slot != "" || input.node.GroupType != "" || input.node.GroupID != "") {
		return fmt.Errorf("%s: root nodes cannot set slot or group placement", input.path)
	}
	if (input.node.GroupType == "") != (input.node.GroupID == "") {
		return fmt.Errorf("%s: groupType and groupId must either both be set or both be omitted", input.path)
	}
	if err := validateNodeGroups(input.node, input.path); err != nil {
		return err
	}
	if input.node.Children == nil {
		return fmt.Errorf("%s.children: %w: must be an array (use [] for a leaf node)", input.path, ErrInvalidDocument)
	}
	for i := range input.node.Children {
		childPath := fmt.Sprintf("%s.children[%d]", input.path, i)
		if err := require(ctx, v, "node", nodeValidation{
			node:       input.node.Children[i],
			path:       childPath,
			parentNode: true,
			seenIDs:    input.seenIDs,
		}, childPath); err != nil {
			return err
		}
	}
	return nil
}

func validateNodeGroups(node Node, path string) error {
	for groupType, groups := range node.Groups {
		if groupType == "" || len(groups) == 0 {
			return fmt.Errorf("%s.groups: group type and group list must be non-empty", path)
		}
		seen := make(map[string]struct{}, len(groups))
		for index, group := range groups {
			if group.ID == "" || group.ID != strings.TrimSpace(group.ID) {
				return fmt.Errorf("%s.groups.%s[%d].id: must be non-empty with no surrounding whitespace", path, groupType, index)
			}
			if _, exists := seen[group.ID]; exists {
				return fmt.Errorf("%s.groups.%s[%d].id: duplicate group ID %q", path, groupType, index, group.ID)
			}
			seen[group.ID] = struct{}{}
		}
	}
	return nil
}

type uniqueIDValidation struct {
	value string
	seen  map[string]struct{}
}

func validateUniqueNodeID(_ context.Context, value any, _ ...any) error {
	input, ok := value.(uniqueIDValidation)
	if !ok {
		return fmt.Errorf("expected node ID validation input, got %T", value)
	}
	if _, exists := input.seen[input.value]; exists {
		return errors.New("duplicate node ID")
	}
	input.seen[input.value] = struct{}{}
	return nil
}

func validateProps(_ context.Context, value any, _ ...any) error {
	props, ok := value.(map[string]json.RawMessage)
	if !ok {
		return fmt.Errorf("expected JSON properties object, got %T", value)
	}
	for key, raw := range props {
		if !utf8.ValidString(key) {
			return errors.New("property names must be valid UTF-8")
		}
		if key == "" || key != strings.TrimSpace(key) {
			return errors.New("property names must be non-empty and have no surrounding whitespace")
		}
		if !utf8.Valid(raw) || !json.Valid(raw) {
			return fmt.Errorf("property %q is not valid JSON", key)
		}
	}
	return nil
}

type layoutValidation struct {
	layout Layout
	path   string
}

func validateLayout(ctx context.Context, v *validate.Validator, input layoutValidation) error {
	l := input.layout
	if l.Width != nil {
		if err := require(ctx, v, "dimension", dimensionValidation{value: *l.Width, kind: dimensionSize}, input.path+".width"); err != nil {
			return err
		}
	}
	if l.Height != nil {
		if err := require(ctx, v, "dimension", dimensionValidation{value: *l.Height, kind: dimensionSize}, input.path+".height"); err != nil {
			return err
		}
	}
	if l.Direction != "" && l.Direction != FlowRow && l.Direction != FlowColumn {
		return fmt.Errorf("%s.direction: must be %q or %q", input.path, FlowRow, FlowColumn)
	}
	if l.Gap != nil {
		if err := require(ctx, v, "dimension", dimensionValidation{value: *l.Gap, kind: dimensionSpacing}, input.path+".gap"); err != nil {
			return err
		}
	}
	if l.Padding != nil {
		for _, side := range []struct {
			name  string
			value Dimension
		}{
			{"top", l.Padding.Top}, {"right", l.Padding.Right}, {"bottom", l.Padding.Bottom}, {"left", l.Padding.Left},
		} {
			if err := require(ctx, v, "dimension", dimensionValidation{value: side.value, kind: dimensionSpacing}, input.path+".padding."+side.name); err != nil {
				return err
			}
		}
	}
	if l.AlignItems != "" && l.AlignItems != AlignStart && l.AlignItems != AlignCenter && l.AlignItems != AlignEnd && l.AlignItems != AlignStretch {
		return fmt.Errorf("%s.alignItems: unsupported alignment %q", input.path, l.AlignItems)
	}
	switch l.JustifyContent {
	case "", JustifyStart, JustifyCenter, JustifyEnd, JustifySpaceBetween, JustifySpaceAround, JustifySpaceEvenly:
	default:
		return fmt.Errorf("%s.justifyContent: unsupported distribution %q", input.path, l.JustifyContent)
	}
	return nil
}

type dimensionKind uint8

const (
	dimensionSize dimensionKind = iota
	dimensionSpacing
)

type dimensionValidation struct {
	value Dimension
	kind  dimensionKind
}

func validateDimension(_ context.Context, value any, _ ...any) error {
	input, ok := value.(dimensionValidation)
	if !ok {
		return fmt.Errorf("expected dimension validation input, got %T", value)
	}
	if math.IsNaN(input.value.Value) || math.IsInf(input.value.Value, 0) {
		return errors.New("must be a finite number")
	}
	switch input.value.Unit {
	case UnitPercent, UnitEM, UnitVW, UnitVH:
	default:
		return fmt.Errorf("unsupported unit %q (expected %q, %q, %q, or %q)", input.value.Unit, UnitPercent, UnitEM, UnitVW, UnitVH)
	}
	switch input.kind {
	case dimensionSize:
		if input.value.Value <= 0 {
			return errors.New("must be greater than zero")
		}
	case dimensionSpacing:
		if input.value.Value < 0 {
			return errors.New("must not be negative")
		}
	default:
		return fmt.Errorf("unknown dimension kind %d", input.kind)
	}
	return nil
}

// MarshalJSON validates the page before producing its persisted representation.
func (p Page) MarshalJSON() ([]byte, error) {
	if err := p.Validate(); err != nil {
		return nil, err
	}
	type pageJSON Page
	return json.Marshal(pageJSON(p))
}

// UnmarshalJSON decodes the current schema or migrates the previous version,
// leaving the receiver untouched when decoding or validation fails.
func (p *Page) UnmarshalJSON(data []byte) error {
	decoded, err := UnmarshalPage(data)
	if err != nil {
		return err
	}
	*p = decoded
	return nil
}

// UnmarshalPage reads a document, migrates schema v1, reports unsupported
// versions explicitly, and rejects unknown fields in each supported schema.
func UnmarshalPage(data []byte) (Page, error) {
	var header map[string]json.RawMessage
	headerDecoder := json.NewDecoder(bytes.NewReader(data))
	if err := headerDecoder.Decode(&header); err != nil {
		return Page{}, fmt.Errorf("decode page document header: %w", err)
	}
	if header == nil {
		return Page{}, fmt.Errorf("decode page document header: %w: expected JSON object", ErrInvalidDocument)
	}
	if err := ensureJSONEOF(headerDecoder); err != nil {
		return Page{}, fmt.Errorf("decode page document header: %w", err)
	}
	versionRaw, ok := header["schemaVersion"]
	if !ok {
		return Page{}, ErrMissingSchemaVersion
	}
	if bytes.Equal(bytes.TrimSpace(versionRaw), []byte("null")) {
		return Page{}, errors.New("schemaVersion must be an integer")
	}
	var version int
	if err := json.Unmarshal(versionRaw, &version); err != nil {
		return Page{}, fmt.Errorf("schemaVersion must be an integer: %w", err)
	}
	if version == 1 {
		return unmarshalPageV1(data)
	}
	if version != CurrentSchemaVersion {
		return Page{}, &UnsupportedSchemaVersionError{Received: version, Supported: CurrentSchemaVersion}
	}

	type pageJSON Page
	var decoded pageJSON
	decoder := json.NewDecoder(bytes.NewReader(data))
	decoder.DisallowUnknownFields()
	if err := decoder.Decode(&decoded); err != nil {
		return Page{}, fmt.Errorf("decode page document: %w", err)
	}
	if err := ensureJSONEOF(decoder); err != nil {
		return Page{}, fmt.Errorf("decode page document: %w", err)
	}
	page := Page(decoded)
	if err := page.Validate(); err != nil {
		return Page{}, err
	}
	return page, nil
}

type pageV1 struct {
	SchemaVersion int       `json:"schemaVersion"`
	ID            string    `json:"id"`
	Name          string    `json:"name"`
	CreatedAt     time.Time `json:"createdAt"`
	UpdatedAt     time.Time `json:"updatedAt"`
	Revision      uint64    `json:"revision"`
	Nodes         []nodeV1  `json:"nodes"`
}

type nodeV1 struct {
	ID       string                     `json:"id"`
	Type     string                     `json:"type"`
	Props    map[string]json.RawMessage `json:"props,omitempty"`
	Layout   layoutV1                   `json:"layout"`
	Children []nodeV1                   `json:"children"`
}

type layoutV1 struct {
	Width          *Dimension     `json:"width,omitempty"`
	Height         *Dimension     `json:"height,omitempty"`
	X              *Dimension     `json:"x,omitempty"`
	Y              *Dimension     `json:"y,omitempty"`
	AutoLayout     bool           `json:"autoLayout"`
	Direction      FlowDirection  `json:"direction,omitempty"`
	Gap            *Dimension     `json:"gap,omitempty"`
	Padding        *Insets        `json:"padding,omitempty"`
	AlignItems     Alignment      `json:"alignItems,omitempty"`
	JustifyContent JustifyContent `json:"justifyContent,omitempty"`
}

type nodePlacementV2 struct {
	slot      string
	groupType string
	groupID   string
}

func unmarshalPageV1(data []byte) (Page, error) {
	var decoded pageV1
	decoder := json.NewDecoder(bytes.NewReader(data))
	decoder.DisallowUnknownFields()
	if err := decoder.Decode(&decoded); err != nil {
		return Page{}, fmt.Errorf("decode page v1 document: %w", err)
	}
	if err := ensureJSONEOF(decoder); err != nil {
		return Page{}, fmt.Errorf("decode page v1 document: %w", err)
	}
	if decoded.Nodes == nil {
		return Page{}, fmt.Errorf("nodes: %w: must be an array (use [] for an empty page)", ErrInvalidDocument)
	}
	page := Page{
		SchemaVersion: CurrentSchemaVersion,
		ID:            decoded.ID,
		Name:          decoded.Name,
		CreatedAt:     decoded.CreatedAt,
		UpdatedAt:     decoded.UpdatedAt,
		Revision:      decoded.Revision,
		Nodes:         make([]Node, len(decoded.Nodes)),
		migrated:      true,
	}
	for index, node := range decoded.Nodes {
		migrated, err := migrateNodeV1(node, nodePlacementV2{})
		if err != nil {
			return Page{}, fmt.Errorf("nodes[%d]: %w", index, err)
		}
		page.Nodes[index] = migrated
	}
	if err := page.Validate(); err != nil {
		return Page{}, err
	}
	return page, nil
}

func migrateNodeV1(source nodeV1, placement nodePlacementV2) (Node, error) {
	node := Node{
		ID:    source.ID,
		Type:  source.Type,
		Props: make(map[string]json.RawMessage),
		Layout: Layout{
			Width: source.Layout.Width, Height: source.Layout.Height,
			Direction: source.Layout.Direction, Gap: source.Layout.Gap,
			Padding: source.Layout.Padding, AlignItems: source.Layout.AlignItems,
			JustifyContent: source.Layout.JustifyContent,
		},
		Slot: placement.slot, GroupType: placement.groupType, GroupID: placement.groupID,
		Children: make([]Node, len(source.Children)),
	}
	definition, known, err := componentcatalog.Find(source.Type)
	if err != nil {
		return Node{}, fmt.Errorf("read component definition %q: %w", source.Type, err)
	}
	if known {
		node.Props, err = componentcatalog.DefaultProps(source.Type)
		if err != nil {
			return Node{}, err
		}
		allowed := make(map[string]struct{}, len(definition.Properties))
		for _, property := range definition.Properties {
			allowed[property.Key] = struct{}{}
		}
		for key, value := range source.Props {
			if _, ok := allowed[key]; ok {
				node.Props[key] = append(json.RawMessage(nil), value...)
				continue
			}
			if node.LegacyProps == nil {
				node.LegacyProps = make(map[string]json.RawMessage)
			}
			node.LegacyProps[key] = append(json.RawMessage(nil), value...)
		}
	} else {
		for key, value := range source.Props {
			node.Props[key] = append(json.RawMessage(nil), value...)
		}
	}
	if len(source.Children) > 0 {
		childPlacement := nodePlacementV2{slot: definition.DefaultSlot}
		if known && definition.DefaultGroupType != "" {
			for _, group := range definition.Groups {
				if group.ID == definition.DefaultGroupType && len(group.Slots) > 0 {
					childPlacement.slot = group.Slots[0].ID
					for _, slot := range group.Slots {
						if slot.ID == definition.DefaultSlot {
							childPlacement.slot = slot.ID
							break
						}
					}
					childPlacement.groupType = group.ID
					childPlacement.groupID = "migrated-" + source.ID
					break
				}
			}
		}
		if !known || childPlacement.slot == "" {
			childPlacement.slot = "content"
		}
		if childPlacement.groupType != "" {
			node.Groups = map[string][]NodeGroup{
				childPlacement.groupType: {{ID: childPlacement.groupID}},
			}
		}
		for index, child := range source.Children {
			migrated, err := migrateNodeV1(child, childPlacement)
			if err != nil {
				return Node{}, fmt.Errorf("children[%d]: %w", index, err)
			}
			node.Children[index] = migrated
		}
	}
	return node, nil
}

func ensureJSONEOF(decoder *json.Decoder) error {
	var extra any
	if err := decoder.Decode(&extra); err == io.EOF {
		return nil
	} else if err != nil {
		return err
	}
	return errors.New("unexpected data after JSON document")
}
