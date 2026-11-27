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
