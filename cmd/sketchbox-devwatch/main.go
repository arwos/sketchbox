/*
 *  Copyright (c) 2026 Mikhail Knyazhev <markus621@yandex.com>. All rights reserved.
 *  Use of this source code is governed by a GPL-3.0 license that can be found in the LICENSE file.
 */

// Command sketchbox-devwatch rebuilds and restarts Sketchbox on filesystem events.
package main

import (
	"errors"
	"fmt"
	"io/fs"
	"log"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"time"

	"github.com/fsnotify/fsnotify"
)

const debounce = 5 * time.Second

func main() {
	args := os.Args[1:]
	if len(args) > 0 && args[0] == "--" {
		args = args[1:]
	}
	root, err := filepath.Abs(filepath.Join("..", ".."))
	if err != nil {
		log.Fatal(err)
	}
	watcher, err := fsnotify.NewWatcher()
	if err != nil {
		log.Fatal(err)
	}
	defer func() { _ = watcher.Close() }()
	if err := watchTree(watcher, root); err != nil {
		log.Fatal(err)
	}

	child, done := rebuild(root, args)
	for {
		select {
		case event, ok := <-watcher.Events:
			if !ok {
				return
			}
			if !relevant(root, event.Name) || event.Op&(fsnotify.Write|fsnotify.Create|fsnotify.Remove|fsnotify.Rename) == 0 {
				continue
			}
			if event.Op&fsnotify.Create != 0 {
				if info, err := os.Stat(event.Name); err == nil && info.IsDir() {
					if err := watchTree(watcher, event.Name); err != nil {
						log.Printf("не удалось начать наблюдение за %s: %v", event.Name, err)
					}
				}
			}
			if !debounceEvents(watcher, root, event.Name) {
				continue
			}
			log.Printf("изменения обнаружены (%s: %s), пересобираю и перезапускаю Sketchbox", event.Op, event.Name)
			stop(child, done)
			child, done = rebuild(root, args)
		case err, ok := <-watcher.Errors:
			if !ok {
				return
			}
			log.Printf("ошибка наблюдения за файлами: %v", err)
		case err, ok := <-done:
			if ok && err != nil && !errors.Is(err, os.ErrProcessDone) {
				log.Printf("Sketchbox завершился: %v; жду изменений исходников", err)
			}
			child, done = nil, nil
		}
	}
}

func rebuild(root string, args []string) (*exec.Cmd, <-chan error) {
	build := exec.Command("make", "build")
	build.Dir, build.Stdout, build.Stderr = root, os.Stdout, os.Stderr
	log.Println("собираю Sketchbox")
	if err := build.Run(); err != nil {
		log.Printf("сборка завершилась с ошибкой: %v; исправьте её и сохраните исходники для повтора", err)
		return nil, nil
	}
	binary := "./sketchbox"
	if runtime.GOOS == "windows" {
		binary = ".\\sketchbox.exe"
	}
	child := exec.Command(binary, args...)
	child.Dir, child.Stdout, child.Stderr, child.Stdin = root, os.Stdout, os.Stderr, os.Stdin
	if err := child.Start(); err != nil {
		log.Printf("не удалось запустить Sketchbox: %v", err)
		return nil, nil
	}
	done := make(chan error, 1)
	go func() { done <- child.Wait() }()
	log.Println("Sketchbox запущен; ожидаю события файловой системы")
	return child, done
}

func stop(child *exec.Cmd, done <-chan error) {
	if child == nil || child.Process == nil {
		return
	}
	if err := child.Process.Kill(); err != nil && !errors.Is(err, os.ErrProcessDone) {
		log.Printf("не удалось остановить Sketchbox: %v", err)
	}
	if done != nil {
		<-done
	}
}

func watchTree(watcher *fsnotify.Watcher, path string) error {
	return filepath.WalkDir(path, func(current string, entry fs.DirEntry, err error) error {
		if err != nil {
			return nil //nolint: nilerr
		}
		if entry.IsDir() {
			if current != path && ignoredDirectory(entry.Name()) {
				return filepath.SkipDir
			}
			if !relevantRootPath(path, current) && current != path {
				return filepath.SkipDir
			}
			if err := watcher.Add(current); err != nil {
				return fmt.Errorf("watch %s: %w", current, err)
			}
		}
		return nil
	})
}

func relevant(root, path string) bool {
	rel, err := filepath.Rel(root, path)
	if err != nil || rel == ".." || strings.HasPrefix(rel, ".."+string(filepath.Separator)) {
		return false
	}
	rel = filepath.ToSlash(rel)
	if rel == "Makefile" || rel == "go.mod" || rel == "go.sum" {
		return true
	}
	if rel == "internal/services/componentcatalog/catalog.json" || strings.HasPrefix(rel, "internal/webui/assets/dist/") {
		return false
	}
	for _, dir := range []string{"cmd/", "internal/", "web/"} {
		if strings.HasPrefix(rel, dir) {
			for _, part := range strings.Split(rel, "/") {
				if ignoredDirectory(part) {
					return false
				}
			}
			return true
		}
	}
	return false
}

func relevantRootPath(root, path string) bool {
	rel, err := filepath.Rel(root, path)
	if err != nil {
		return false
	}
	if rel == "." {
		return true
	}
	return rel == "cmd" || rel == "internal" || rel == "web" || strings.HasPrefix(rel, "cmd"+string(filepath.Separator)) || strings.HasPrefix(rel, "internal"+string(filepath.Separator)) || strings.HasPrefix(rel, "web"+string(filepath.Separator))
}

func ignoredDirectory(name string) bool {
	return name == ".git" || name == "node_modules" || name == "dist" || name == ".playwright-mcp" || strings.HasPrefix(name, ".codex") || strings.HasPrefix(name, "_tmp_")
}

func debounceEvents(watcher *fsnotify.Watcher, root, firstPath string) bool {
	timer := time.NewTimer(debounce)
	defer timer.Stop()
	changed := relevant(root, firstPath)
	for {
		select {
		case event, ok := <-watcher.Events:
			if !ok {
				return changed
			}
			if relevant(root, event.Name) && event.Op&(fsnotify.Write|fsnotify.Create|fsnotify.Remove|fsnotify.Rename) != 0 {
				changed = true
				if event.Op&fsnotify.Create != 0 {
					if info, err := os.Stat(event.Name); err == nil && info.IsDir() {
						_ = watchTree(watcher, event.Name)
					}
				}
				timer.Reset(debounce)
			}
		case <-timer.C:
			return changed
		}
	}
}
