package settings

import (
	"os"
	"path/filepath"
	"runtime"
	"testing"
)

func TestLoadUsesDefaultsWhenDefaultConfigIsMissing(t *testing.T) {
	configHome := t.TempDir()
	switch runtime.GOOS {
	case "windows":
		t.Setenv("APPDATA", configHome)
	case "darwin":
		t.Setenv("HOME", configHome)
	default:
		t.Setenv("XDG_CONFIG_HOME", configHome)
	}

	configuration, err := Load("")
	if err != nil {
		t.Fatalf("Load() error = %v", err)
	}
	if configuration.Port != defaultPort {
		t.Fatalf("Port = %d, want %d", configuration.Port, defaultPort)
	}
	if got, want := configuration.HTTPAddress(), "127.0.0.1:8080"; got != want {
		t.Fatalf("HTTPAddress() = %q, want %q", got, want)
	}
}

func TestLoadReadsUNICPortAndKeepsLoopbackAddress(t *testing.T) {
	path := filepath.Join(t.TempDir(), "config.unic")
	if err := os.WriteFile(path, []byte("port 9090;\n"), 0o600); err != nil {
		t.Fatalf("write config: %v", err)
	}

	configuration, err := Load(path)
	if err != nil {
		t.Fatalf("Load() error = %v", err)
	}
	if configuration.Port != 9090 {
		t.Fatalf("Port = %d, want 9090", configuration.Port)
	}
	if got, want := configuration.HTTPAddress(), "127.0.0.1:9090"; got != want {
		t.Fatalf("HTTPAddress() = %q, want %q", got, want)
	}
}

func TestLoadRejectsInvalidPort(t *testing.T) {
	path := filepath.Join(t.TempDir(), "config.unic")
	if err := os.WriteFile(path, []byte("port 0;\n"), 0o600); err != nil {
		t.Fatalf("write config: %v", err)
	}

	if _, err := Load(path); err == nil {
		t.Fatal("Load() error = nil, want invalid port error")
	}
}

func TestLoadRejectsMissingExplicitConfig(t *testing.T) {
	path := filepath.Join(t.TempDir(), "missing.unic")
	if _, err := Load(path); err == nil {
		t.Fatal("Load() error = nil, want missing explicit config error")
	}
}
