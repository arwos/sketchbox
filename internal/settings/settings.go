/*
 *  Copyright (c) 2026 Mikhail Knyazhev <markus621@yandex.com>. All rights reserved.
 *  Use of this source code is governed by a GPL-3.0 license that can be found in the LICENSE file.
 */

package settings

import (
	"errors"
	"fmt"
	"io/fs"
	"net"
	"os"
	"path/filepath"
	"strconv"

	"go.osspkg.com/unic"
)

const defaultPort uint16 = 8080

const (
	defaultListenHost      = "127.0.0.1"
	containerListenHostEnv = "SKETCHBOX_LISTEN_HOST"
)

type Settings struct {
	Port           uint16   `unic:"port,default=8080"`
	ListenHost     string   `unic:"listen_host,omitempty"`
	MCPEnabled     bool     `unic:"mcp_enabled"`
	AllowedOrigins []string `unic:"allowed_origins,omitempty"`
}

func DefaultConfigPath() (string, error) {
	configDir, err := os.UserConfigDir()
	if err != nil {
		return "", fmt.Errorf("resolve user config directory: %w", err)
	}
	return filepath.Join(configDir, "sketchbox", "config.unic"), nil
}

func Load(path string) (Settings, error) {
	explicitPath := path != ""
	if !explicitPath {
		var err error
		path, err = DefaultConfigPath()
		if err != nil {
			return Settings{}, err
		}
	}

	configuration := Settings{Port: defaultPort, MCPEnabled: true}
	data, err := os.ReadFile(path)
	if errors.Is(err, fs.ErrNotExist) && !explicitPath {
		return configuration, nil
	}
	if err != nil {
		return Settings{}, fmt.Errorf("read Sketchbox config %q: %w", path, err)
	}
	if err := unic.Unmarshal(data, &configuration); err != nil {
		return Settings{}, fmt.Errorf("parse Sketchbox config %q: %w", path, err)
	}
	if configuration.Port == 0 {
		return Settings{}, fmt.Errorf("parse Sketchbox config %q: port must be between 1 and 65535", path)
	}
	if configuration.ListenHost != "" && net.ParseIP(configuration.ListenHost) == nil {
		return Settings{}, fmt.Errorf("parse Sketchbox config %q: listen_host must be an IP address", path)
	}
	return configuration, nil
}

func (configuration Settings) HTTPAddress() string {
	listenHost := configuration.ListenHost
	if listenHost == "" {
		listenHost = defaultListenHost
		// Compose sets this override inside the container; its published host
		// port is separately constrained to loopback in deploy/compose.yaml.
		if os.Getenv(containerListenHostEnv) == "0.0.0.0" {
			listenHost = "0.0.0.0"
		}
	}
	return net.JoinHostPort(listenHost, strconv.FormatUint(uint64(configuration.Port), 10))
}
