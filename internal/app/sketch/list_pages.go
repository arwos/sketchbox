package sketch

import (
	"context"

	"github.com/arwos/sketchbox/internal/services/documents"
)

func (c *Controller) ListPages(ctx context.Context) ([]documents.PageSummary, error) {
	return c.store.ListPages(ctx)
}
