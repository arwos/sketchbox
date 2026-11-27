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
)

const CurrentSchemaVersion = 1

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

// Page is the persisted, versioned source document for a wireframe page.
type Page struct {
	SchemaVersion int       `json:"schemaVersion"`
	ID            string    `json:"id"`
	Name          string    `json:"name"`
	CreatedAt     time.Time `json:"createdAt"`
	UpdatedAt     time.Time `json:"updatedAt"`
	Revision      uint64    `json:"revision"`
	Nodes         []Node    `json:"nodes"`
}

// Node is a component instance in the page tree. Component types are kept as
// strings so documents remain readable when the available catalog changes.
type Node struct {
	ID       string                     `json:"id"`
	Type     string                     `json:"type"`
	Props    map[string]json.RawMessage `json:"props,omitempty"`
	Layout   Layout                     `json:"layout"`
	Children []Node                     `json:"children"`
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

// Layout describes the node's size and how this node arranges its children.
// X/Y locate this node in its parent when that parent uses free positioning.
// AutoLayout selects row/column flow for this node's children.
type Layout struct {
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
			node:             page.Nodes[i],
			path:             path,
			parentAutoLayout: false,
			seenIDs:          seen,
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
	node             Node
	path             string
	parentAutoLayout bool
	seenIDs          map[string]struct{}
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
	if err := require(ctx, v, "node-layout", layoutValidation{layout: input.node.Layout, path: input.path + ".layout", parentAutoLayout: input.parentAutoLayout}, input.path+".layout"); err != nil {
		return err
	}
	if input.node.Children == nil {
		return fmt.Errorf("%s.children: %w: must be an array (use [] for a leaf node)", input.path, ErrInvalidDocument)
	}
	for i := range input.node.Children {
		childPath := fmt.Sprintf("%s.children[%d]", input.path, i)
		if err := require(ctx, v, "node", nodeValidation{
			node:             input.node.Children[i],
			path:             childPath,
			parentAutoLayout: input.node.Layout.AutoLayout,
			seenIDs:          input.seenIDs,
		}, childPath); err != nil {
			return err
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
	layout           Layout
	path             string
	parentAutoLayout bool
}

func validateLayout(ctx context.Context, v *validate.Validator, input layoutValidation) error {
	l := input.layout
	if !input.parentAutoLayout && (l.Width == nil || l.Height == nil) {
		return fmt.Errorf("%s: width and height are required when the parent uses free positioning", input.path)
	}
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
	if (l.X == nil) != (l.Y == nil) {
		return fmt.Errorf("%s: x and y must either both be set or both be omitted", input.path)
	}
	if input.parentAutoLayout && l.X != nil {
		return fmt.Errorf("%s: x/y are not used for children of an Auto Layout node", input.path)
	}
	if !input.parentAutoLayout && l.X == nil {
		return fmt.Errorf("%s: x and y are required when the parent uses free positioning", input.path)
	}
	if l.X != nil {
		if err := require(ctx, v, "dimension", dimensionValidation{value: *l.X, kind: dimensionOffset}, input.path+".x"); err != nil {
			return err
		}
		if err := require(ctx, v, "dimension", dimensionValidation{value: *l.Y, kind: dimensionOffset}, input.path+".y"); err != nil {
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
	if !l.AutoLayout {
		return nil
	}
	if l.Direction == "" {
		return fmt.Errorf("%s.direction: must be %q or %q", input.path, FlowRow, FlowColumn)
	}
	if l.Gap == nil {
		return fmt.Errorf("%s.gap: required when autoLayout=true", input.path)
	}
	if l.Padding == nil {
		return fmt.Errorf("%s.padding: required when autoLayout=true", input.path)
	}
	if l.AlignItems == "" {
		return fmt.Errorf("%s.alignItems: unsupported alignment %q", input.path, l.AlignItems)
	}
	if l.JustifyContent == "" {
		return fmt.Errorf("%s.justifyContent: unsupported distribution %q", input.path, l.JustifyContent)
	}
	return nil
}

type dimensionKind uint8

const (
	dimensionSize dimensionKind = iota
	dimensionOffset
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
	case dimensionOffset:
		// Negative positions are valid for partially off-canvas wireframes.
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

// UnmarshalJSON decodes only the current schema version and leaves the receiver
// untouched when decoding or validation fails.
func (p *Page) UnmarshalJSON(data []byte) error {
	decoded, err := UnmarshalPage(data)
	if err != nil {
		return err
	}
	*p = decoded
	return nil
}

// UnmarshalPage reads a document, reports unsupported versions explicitly, and
// rejects unknown fields so schema changes require an intentional version bump.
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

func ensureJSONEOF(decoder *json.Decoder) error {
	var extra any
	if err := decoder.Decode(&extra); err == io.EOF {
		return nil
	} else if err != nil {
		return err
	}
	return errors.New("unexpected data after JSON document")
}
