/*
 *  Copyright (c) 2026 Mikhail Knyazhev <markus621@yandex.com>. All rights reserved.
 *  Use of this source code is governed by a GPL-3.0 license that can be found in the LICENSE file.
 */

package service

import (
	"errors"
	"flag"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strconv"
	"strings"

	"github.com/arwos/sketchbox/internal/settings"
)

const marker = "# Managed by Sketchbox."

// Run installs or removes the current user's systemd service and app launcher.
func Run(args []string) error {
	flags := flag.NewFlagSet("service", flag.ContinueOnError)
	flags.SetOutput(os.Stderr)
	if err := flags.Parse(args); err != nil {
		return err
	}
	if runtime.GOOS != "linux" {
		return errors.New("service install/uninstall is supported on Linux only")
	}
	if flags.NArg() != 1 {
		return errors.New("usage: sketchbox service install|uninstall")
	}
	configRoot, err := os.UserConfigDir()
	if err != nil {
		return fmt.Errorf("resolve user config directory: %w", err)
	}
	dataRoot := os.Getenv("XDG_DATA_HOME")
	if dataRoot == "" {
		home, err := os.UserHomeDir()
		if err != nil {
			return fmt.Errorf("resolve user home: %w", err)
		}
		dataRoot = filepath.Join(home, ".local", "share")
	}
	unit := filepath.Join(configRoot, "systemd", "user", "sketchbox.service")
	launcher := filepath.Join(dataRoot, "applications", "sketchbox.desktop")
	switch flags.Arg(0) {
	case "install":
		return install(configRoot, unit, launcher)
	case "uninstall":
		return uninstall(unit, launcher)
	default:
		return errors.New("usage: sketchbox service install|uninstall")
	}
}

func install(configRoot, unitPath, launcherPath string) error {
	executable, err := os.Executable()
	if err != nil {
		return fmt.Errorf("resolve Sketchbox executable: %w", err)
	}
	if resolved, err := filepath.EvalSymlinks(executable); err == nil {
		executable = resolved
	}
	configuration, err := settings.Load("")
	if err != nil {
		return err
	}
	port := strconv.Itoa(int(configuration.Port))
	unit := marker + "\n[Unit]\nDescription=Sketchbox local wireframe editor\nAfter=default.target\n\n[Service]\nType=simple\nEnvironment=XDG_CONFIG_HOME=" + systemdQuote(configRoot) + "\nExecStart=" + systemdQuote(executable) + "\nRestart=on-failure\nRestartSec=2\n\n[Install]\nWantedBy=default.target\n"
	launcher := marker + "\n[Desktop Entry]\nType=Application\nName=Sketchbox\nComment=Open the local Sketchbox editor\nExec=xdg-open http://127.0.0.1:" + port + "\nIcon=web-browser\nTerminal=false\nCategories=Development;WebDevelopment;\n"
	if err := writeManaged(unitPath, unit); err != nil {
		return err
	}
	if err := writeManaged(launcherPath, launcher); err != nil {
		return err
	}
	if err := reloadSystemd(); err != nil {
		return err
	}
	if err := enableSketchboxService(); err != nil {
		return err
	}
	fmt.Printf("Sketchbox installed. Open it from the application menu at http://127.0.0.1:%s\n", port)
	return nil
}

func uninstall(unitPath, launcherPath string) error {
	var result error
	if err := disableSketchboxService(); err != nil {
		result = errors.Join(result, fmt.Errorf("stop/disable service: %w", err))
	}
	for _, path := range []string{unitPath, launcherPath} {
		if err := removeManaged(path); err != nil {
			result = errors.Join(result, err)
		}
	}
	if err := reloadSystemd(); err != nil {
		result = errors.Join(result, err)
	}
	return result
}

func systemdQuote(value string) string {
	return strings.ReplaceAll(strconv.Quote(value), "%", "%%")
}

func writeManaged(path, content string) error {
	if current, err := os.ReadFile(path); err == nil && !strings.HasPrefix(string(current), marker) {
		return fmt.Errorf("refusing to overwrite unmanaged file %q", path)
	} else if err != nil && !errors.Is(err, os.ErrNotExist) {
		return fmt.Errorf("read %q: %w", path, err)
	}
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		return fmt.Errorf("create directory for %q: %w", path, err)
	}
	if err := os.WriteFile(path, []byte(content), 0o644); err != nil {
		return fmt.Errorf("write %q: %w", path, err)
	}
	return nil
}

func removeManaged(path string) error {
	content, err := os.ReadFile(path)
	if errors.Is(err, os.ErrNotExist) {
		return nil
	}
	if err != nil {
		return fmt.Errorf("read %q: %w", path, err)
	}
	if !strings.HasPrefix(string(content), marker) {
		return fmt.Errorf("refusing to remove unmanaged file %q", path)
	}
	if err := os.Remove(path); err != nil && !errors.Is(err, os.ErrNotExist) {
		return fmt.Errorf("remove %q: %w", path, err)
	}
	return nil
}

func reloadSystemd() error {
	return runSystemctl(exec.Command("systemctl", "--user", "daemon-reload"), "daemon-reload")
}

func enableSketchboxService() error {
	return runSystemctl(exec.Command("systemctl", "--user", "enable", "--now", "sketchbox.service"), "enable --now sketchbox.service")
}

func disableSketchboxService() error {
	return runSystemctl(exec.Command("systemctl", "--user", "disable", "--now", "sketchbox.service"), "disable --now sketchbox.service")
}

func runSystemctl(command *exec.Cmd, operation string) error {
	command.Stdout, command.Stderr = os.Stdout, os.Stderr
	if err := command.Run(); err != nil {
		return fmt.Errorf("systemctl --user %s: %w", operation, err)
	}
	return nil
}
