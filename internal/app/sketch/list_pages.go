/*
 *  Copyright (c) 2026 Mikhail Knyazhev <markus621@yandex.com>. All rights reserved.
 *  Use of this source code is governed by a GPL-3.0 license that can be found in the LICENSE file.
 */

package sketch

import (
	"context"

	"github.com/arwos/sketchbox/internal/services/documents"
)

func (c *Controller) ListPages(ctx context.Context) ([]documents.PageSummary, error) {
	return c.store.ListPages(ctx)
}
