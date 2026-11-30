/*
 *  Copyright (c) 2026 Mikhail Knyazhev <markus621@yandex.com>. All rights reserved.
 *  Use of this source code is governed by a GPL-3.0 license that can be found in the LICENSE file.
 */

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
