/*
 *  Copyright (c) 2026 Mikhail Knyazhev <markus621@yandex.com>. All rights reserved.
 *  Use of this source code is governed by a GPL-3.0 license that can be found in the LICENSE file.
 */

package mcp

import "encoding/json"

type listPagesInput struct{}

type pageSummary struct {
	ID        string `json:"id"`
	ProjectID string `json:"projectId"`
	Name      string `json:"name"`
	UpdatedAt string `json:"updatedAt"`
}

type listPagesOutput struct {
	Pages []pageSummary `json:"pages"`
}

type listProjectsInput struct{}

type projectSummary struct {
	ID   string `json:"id"`
	Name string `json:"name"`
}

type listProjectsOutput struct {
	Projects []projectSummary `json:"projects"`
}

type createProjectInput struct {
	Name string `json:"name" mcp:"description=Human-readable name for the new project"`
}

type createProjectOutput struct {
	Project json.RawMessage `json:"project"`
}

type getPageInput struct {
	PageID string `json:"pageId" mcp:"description=Stable ID of the page to read"`
}

type getPageOutput struct {
	Page json.RawMessage `json:"page"`
}

type getComponentCatalogInput struct{}

type getComponentCatalogOutput struct {
	Catalog json.RawMessage `json:"catalog"`
}

type createPageInput struct {
	Name      string `json:"name" mcp:"description=Human-readable name for the new page"`
	ProjectID string `json:"projectId,omitempty" mcp:"description=Project stable ID from list_projects; omitted uses the default project"`
}

type createPageOutput struct {
	Page       json.RawMessage `json:"page"`
	IndexStale bool            `json:"indexStale,omitempty"`
}

type mutatePageInput struct {
	PageID           string                   `json:"pageId" mcp:"description=Stable ID of the page to change"`
	ExpectedRevision uint64                   `json:"expectedRevision" mcp:"description=Current document revision from get_page; stale revisions are rejected"`
	Operations       []mutationOperationInput `json:"operations" mcp:"description=Ordered operations applied together as one document revision"`
}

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

type propertyInput struct {
	Key          string   `json:"key" mcp:"description=Property key from the component catalog"`
	StringValue  *string  `json:"stringValue,omitempty" mcp:"description=Set for text or select property values"`
	NumberValue  *float64 `json:"numberValue,omitempty" mcp:"description=Set for number property values"`
	BooleanValue *bool    `json:"booleanValue,omitempty" mcp:"description=Set for boolean property values"`
}

type dimensionInput struct {
	Value float64 `json:"value"`
	Unit  string  `json:"unit"`
}

type insetsInput struct {
	Top    dimensionInput `json:"top"`
	Right  dimensionInput `json:"right"`
	Bottom dimensionInput `json:"bottom"`
	Left   dimensionInput `json:"left"`
}

type layoutInput struct {
	Width          *dimensionInput `json:"width,omitempty"`
	Height         *dimensionInput `json:"height,omitempty"`
	Direction      string          `json:"direction,omitempty"`
	Gap            *dimensionInput `json:"gap,omitempty"`
	Padding        *insetsInput    `json:"padding,omitempty"`
	AlignItems     string          `json:"alignItems,omitempty"`
	JustifyContent string          `json:"justifyContent,omitempty"`
}

type mutatePageOutput struct {
	Success         bool            `json:"success"`
	Page            json.RawMessage `json:"page,omitempty"`
	CurrentRevision uint64          `json:"currentRevision,omitempty"`
	Conflict        bool            `json:"conflict,omitempty"`
	IndexStale      bool            `json:"indexStale,omitempty"`
	Error           string          `json:"error,omitempty"`
}
