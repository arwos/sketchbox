package sketch

import "strings"

// DeletePage removes a persisted page and its in-memory undo/activity state.
func (c *Controller) DeletePage(id string) error {
	id = strings.TrimSpace(id)
	if id == "" {
		return ErrInvalidPage
	}
	c.historyMu.Lock()
	defer c.historyMu.Unlock()
	if err := c.store.DeletePage(id); err != nil {
		return err
	}
	delete(c.undoStacks, id)
	delete(c.undoBytes, id)
	delete(c.activities, id)
	return nil
}
