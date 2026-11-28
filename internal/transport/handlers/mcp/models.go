package mcp

import "encoding/json"

//go:generate go run github.com/mailru/easyjson/easyjson -output_filename=models_easyjson.go models.go

//easyjson:json
type listPagesInput struct{}

//easyjson:json
type pageSummary struct {
	ID        string `json:"id"`
	Name      string `json:"name"`
	UpdatedAt string `json:"updatedAt"`
}

//easyjson:json
type listPagesOutput struct {
	Pages []pageSummary `json:"pages"`
}

//easyjson:json
type getPageInput struct {
	PageID string `json:"pageId" mcp:"description=Stable ID of the page to read"`
}

//easyjson:json
type getPageOutput struct {
	Page json.RawMessage `json:"page"`
}

//easyjson:json
type getComponentCatalogInput struct{}

//easyjson:json
type getComponentCatalogOutput struct {
	Catalog json.RawMessage `json:"catalog"`
}

//easyjson:json
type createPageInput struct {
	Name string `json:"name" mcp:"description=Human-readable name for the new page"`
}

//easyjson:json
type createPageOutput struct {
	Page       json.RawMessage `json:"page"`
	IndexStale bool            `json:"indexStale,omitempty"`
}

//easyjson:json
type mutatePageInput struct {
	PageID           string                   `json:"pageId" mcp:"description=Stable ID of the page to change"`
	ExpectedRevision uint64                   `json:"expectedRevision" mcp:"description=Current document revision from get_page; stale revisions are rejected"`
	Operations       []mutationOperationInput `json:"operations" mcp:"description=Ordered operations applied together as one document revision"`
}

//easyjson:json
type mutationOperationInput struct {
	Operation     string          `json:"operation" mcp:"description=One of add, update, move, delete, group-add, group-delete, or group-move"`
	NodeID        string          `json:"nodeId,omitempty" mcp:"description=Node ID; use a new unique ID for add and the parent node ID for group operations"`
	ComponentType string          `json:"componentType,omitempty" mcp:"description=Catalog component ID; required for add"`
	ParentID      string          `json:"parentId,omitempty" mcp:"description=Destination container ID for add or move; omit to target the page root"`
	SlotID        string          `json:"slotId,omitempty" mcp:"description=Destination named slot from the parent catalog definition; required when adding or moving inside a parent"`
	GroupType     string          `json:"groupType,omitempty" mcp:"description=Repeatable group type from the parent component catalog definition"`
	GroupID       string          `json:"groupId,omitempty" mcp:"description=Target group instance ID for add or move; group-add supplies the new instance ID"`
	Index         *int            `json:"index,omitempty" mcp:"description=Zero-based insertion index; omit to append"`
	Properties    []propertyInput `json:"properties,omitempty" mcp:"description=Property updates for add or update; each entry must set exactly one value field"`
	Layout        *layoutInput    `json:"layout,omitempty" mcp:"description=Full replacement layout for add or update"`
}

//easyjson:json
type propertyInput struct {
	Key          string   `json:"key" mcp:"description=Property key from the component catalog"`
	StringValue  *string  `json:"stringValue,omitempty" mcp:"description=Set for text or select property values"`
	NumberValue  *float64 `json:"numberValue,omitempty" mcp:"description=Set for number property values"`
	BooleanValue *bool    `json:"booleanValue,omitempty" mcp:"description=Set for boolean property values"`
}

//easyjson:json
type dimensionInput struct {
	Value float64 `json:"value"`
	Unit  string  `json:"unit"`
}

//easyjson:json
type insetsInput struct {
	Top    dimensionInput `json:"top"`
	Right  dimensionInput `json:"right"`
	Bottom dimensionInput `json:"bottom"`
	Left   dimensionInput `json:"left"`
}

//easyjson:json
type layoutInput struct {
	Width          *dimensionInput `json:"width,omitempty"`
	Height         *dimensionInput `json:"height,omitempty"`
	Direction      string          `json:"direction,omitempty"`
	Gap            *dimensionInput `json:"gap,omitempty"`
	Padding        *insetsInput    `json:"padding,omitempty"`
	AlignItems     string          `json:"alignItems,omitempty"`
	JustifyContent string          `json:"justifyContent,omitempty"`
}

//easyjson:json
type mutatePageOutput struct {
	Success         bool            `json:"success"`
	Page            json.RawMessage `json:"page,omitempty"`
	CurrentRevision uint64          `json:"currentRevision,omitempty"`
	Conflict        bool            `json:"conflict,omitempty"`
	IndexStale      bool            `json:"indexStale,omitempty"`
	Error           string          `json:"error,omitempty"`
}
