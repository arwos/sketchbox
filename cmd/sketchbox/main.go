/*
 *  Copyright (c) 2026 Mikhail Knyazhev <markus621@yandex.com>. All rights reserved.
 *  Use of this source code is governed by a GPL-3.0 license that can be found in the LICENSE file.
 */

package main

import (
	"context"
	"flag"
	"log"
	"os"
	"os/signal"

	pageexport "github.com/arwos/sketchbox/internal/commands/export"
	"github.com/arwos/sketchbox/internal/commands/serve"
	"github.com/arwos/sketchbox/internal/commands/service"
	"github.com/arwos/sketchbox/internal/settings"
)

func main() {
	if len(os.Args) > 1 && os.Args[1] == "export" {
		if err := pageexport.Run(os.Args[2:]); err != nil {
			log.Printf("sketchbox: %v", err)
			os.Exit(1)
		}
		return
	}
	if len(os.Args) > 1 && os.Args[1] == "service" {
		if err := service.Run(os.Args[2:]); err != nil {
			log.Printf("sketchbox: %v", err)
			os.Exit(1)
		}
		return
	}

	var configPath string
	flag.StringVar(&configPath, "config", "", "path to optional UNIC config file")
	flag.Usage = func() {
		log.Printf("usage: sketchbox [-config <path>] [export --output <path> <page-id>] [service install|uninstall]")
	}
	flag.Parse()
	if flag.NArg() > 0 {
		if flag.Arg(0) == "export" {
			if err := pageexport.Run(flag.Args()[1:]); err != nil {
				log.Printf("sketchbox: %v", err)
				os.Exit(1)
			}
			return
		}
		if flag.Arg(0) == "service" {
			if err := service.Run(flag.Args()[1:]); err != nil {
				log.Printf("sketchbox: %v", err)
				os.Exit(1)
			}
			return
		}
		log.Printf("sketchbox: unknown command %q; use 'export', 'service install|uninstall', or omit the command to start the service", flag.Arg(0))
		os.Exit(2)
	}

	configuration, err := settings.Load(configPath)
	if err != nil {
		log.Printf("sketchbox: %v", err)
		os.Exit(1)
	}

	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt)
	defer stop()

	if err := serve.Run(ctx, configuration); err != nil {
		log.Printf("sketchbox: %v", err)
		os.Exit(1)
	}
}
