package main

import (
	"context"
	"flag"
	"log"
	"os"
	"os/signal"

	"github.com/arwos/sketchbox/internal/commands/serve"
	"github.com/arwos/sketchbox/internal/settings"
)

func main() {
	var configPath string
	flag.StringVar(&configPath, "config", "", "path to optional UNIC config file")
	flag.Parse()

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
