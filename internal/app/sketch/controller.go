package sketch

import (
	"errors"

	"github.com/arwos/sketchbox/internal/services/documents"
)

var (
	ErrInvalidPage    = errors.New("invalid page")
	ErrPageIDMismatch = errors.New("page ID does not match route")
)

// Controller coordinates page operations for the application transports.
type Controller struct {
	store *documents.Store
}

func NewController(store *documents.Store) (*Controller, error) {
	if store == nil {
		return nil, errors.New("page store is required")
	}
	return &Controller{store: store}, nil
}
