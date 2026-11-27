package sketch

import (
	"strings"

	"github.com/arwos/sketchbox/internal/services/documents"
)

func (c *Controller) LoadPage(id string) (documents.Page, error) {
	return c.store.Load(strings.TrimSpace(id))
}
