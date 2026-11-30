/*
 *  Copyright (c) 2026 Mikhail Knyazhev <markus621@yandex.com>. All rights reserved.
 *  Use of this source code is governed by a GPL-3.0 license that can be found in the LICENSE file.
 */

package serve

import (
	"context"
	"errors"
	"net/http"
	"time"

	"github.com/arwos/sketchbox/internal/deps"
	"github.com/arwos/sketchbox/internal/services/documents"
	"github.com/arwos/sketchbox/internal/settings"
)

func Run(ctx context.Context, configuration settings.Settings) (runErr error) {
	store, err := documents.OpenDefaultStore()
	if err != nil {
		return err
	}
	defer func() {
		runErr = errors.Join(runErr, store.Close())
	}()

	handler, err := deps.NewHTTPHandler(store, configuration)
	if err != nil {
		return err
	}
	defer handler.Close()

	server := &http.Server{
		Addr:              configuration.HTTPAddress(),
		Handler:           handler,
		ReadHeaderTimeout: 5 * time.Second,
	}

	result := make(chan error, 1)
	go func() {
		result <- server.ListenAndServe()
	}()

	select {
	case err := <-result:
		if errors.Is(err, http.ErrServerClosed) {
			return nil
		}
		return err
	case <-ctx.Done():
		handler.Close()
		shutdownCtx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()

		if err := server.Shutdown(shutdownCtx); err != nil {
			return err
		}
		err = <-result
		if errors.Is(err, http.ErrServerClosed) {
			return nil
		}
		return err
	}
}
