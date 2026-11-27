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
	store  *documents.Store
	events *EventHub
}

func NewController(store *documents.Store, eventHubs ...*EventHub) (*Controller, error) {
	if store == nil {
		return nil, errors.New("page store is required")
	}
	controller := &Controller{store: store}
	if len(eventHubs) > 0 {
		controller.events = eventHubs[0]
	}
	return controller, nil
}

func (c *Controller) publish(eventType, source string, page documents.Page) {
	if c.events != nil {
		c.events.Publish(PageEvent{Type: eventType, Source: source, Page: page})
	}
}
