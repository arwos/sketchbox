package main

import (
	"context"
	"log"
	"os"
	"os/signal"

	"github.com/arwos/sketchbox/internal/commands/serve"
)

func main() {
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt)
	defer stop()

	if err := serve.Run(ctx); err != nil {
		log.Printf("sketchbox: %v", err)
		os.Exit(1)
	}
}
