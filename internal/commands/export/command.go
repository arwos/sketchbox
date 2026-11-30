/*
 *  Copyright (c) 2026 Mikhail Knyazhev <markus621@yandex.com>. All rights reserved.
 *  Use of this source code is governed by a GPL-3.0 license that can be found in the LICENSE file.
 */

package export

import (
	"errors"
	"flag"
	"fmt"
	"io"
	"os"
	"strings"

	"github.com/arwos/sketchbox/internal/services/documents"
)

const usage = "usage: sketchbox export --output <path> <page-id>"

// Run exports one saved page as a versioned JSON document.
func Run(args []string) (result error) {
	flags := flag.NewFlagSet("export", flag.ContinueOnError)
	flags.SetOutput(os.Stderr)
	var usageErr error
	flags.Usage = func() {
		usageErr = errors.Join(usageErr, writeUsageLine(flags.Output(), usage))
		usageErr = errors.Join(usageErr, writeUsageLine(flags.Output(), "  -o, -output, --output <path>  destination JSON file"))
	}
	var outputPath string
	flags.StringVar(&outputPath, "output", "", "destination JSON file")
	flags.StringVar(&outputPath, "o", "", "same as -output")
	if err := flags.Parse(args); err != nil {
		if errors.Is(err, flag.ErrHelp) {
			return usageErr
		}
		return err
	}
	if flags.NArg() != 1 {
		return fmt.Errorf("%s (received %d page IDs)", usage, flags.NArg())
	}
	pageID := strings.TrimSpace(flags.Arg(0))
	outputPath = strings.TrimSpace(outputPath)
	if pageID == "" {
		return errors.New("page ID is required")
	}
	if outputPath == "" {
		return errors.New("export output path is required")
	}

	store, err := documents.OpenDefaultStore()
	if err != nil {
		return fmt.Errorf("open Sketchbox page store: %w", err)
	}
	defer func() { result = errors.Join(result, store.Close()) }()
	if err := store.ExportJSON(pageID, outputPath); err != nil {
		return err
	}
	return nil
}

func writeUsageLine(writer io.Writer, line string) error {
	if _, err := fmt.Fprintln(writer, line); err != nil {
		return fmt.Errorf("write export usage: %w", err)
	}
	return nil
}
