/*
 *  Copyright (c) 2026 Mikhail Knyazhev <markus621@yandex.com>. All rights reserved.
 *  Use of this source code is governed by a GPL-3.0 license that can be found in the LICENSE file.
 */

package sketch

import (
	"strings"

	"github.com/arwos/sketchbox/internal/services/documents"
)

func (c *Controller) LoadPage(id string) (documents.Page, error) {
	return c.store.Load(strings.TrimSpace(id))
}
