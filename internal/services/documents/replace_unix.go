//go:build !windows

/*
 *  Copyright (c) 2026 Mikhail Knyazhev <markus621@yandex.com>. All rights reserved.
 *  Use of this source code is governed by a GPL-3.0 license that can be found in the LICENSE file.
 */

package documents

import (
	"errors"
	"fmt"
	"os"
)

func replaceFile(source, destination string) error {
	if err := os.Rename(source, destination); err != nil {
		return err
	}
	return nil
}

func syncDirectory(directory string) (result error) {
	file, err := os.Open(directory)
	if err != nil {
		return fmt.Errorf("open directory: %w", err)
	}
	defer func() {
		if err := file.Close(); err != nil {
			result = errors.Join(result, fmt.Errorf("close directory: %w", err))
		}
	}()
	if err := file.Sync(); err != nil {
		return fmt.Errorf("sync directory entry: %w", err)
	}
	return nil
}
