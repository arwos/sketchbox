/*
 *  Copyright (c) 2026 Mikhail Knyazhev <markus621@yandex.com>. All rights reserved.
 *  Use of this source code is governed by a GPL-3.0 license that can be found in the LICENSE file.
 */

// Package componentcatalog embeds the component catalog shared with the web editor.
package componentcatalog

import (
	_ "embed"
	"encoding/json"
	"errors"
	"fmt"
	"math"
	"sync"
)

// catalogJSON is generated from the frontend catalog at build time.
//
//go:embed catalog.json
var catalogJSON string

var (
	definitionsOnce sync.Once
	definitions     map[string]Definition
	definitionsErr  error
)

// Definition describes a component and the properties accepted by the editor.
type Definition struct {
	ID               string     `json:"id"`
	DisplayName      string     `json:"displayName"`
	Category         string     `json:"category"`
	AcceptsChildren  bool       `json:"acceptsChildren"`
	Properties       []Property `json:"properties"`
	Slots            []Slot     `json:"slots"`
	Groups           []Group    `json:"groups"`
	DefaultSlot      string     `json:"defaultSlot"`
	DefaultGroupType string     `json:"defaultGroupType"`
	DefaultWidth     string     `json:"defaultWidth"`
}

// Slot describes an ordered destination for child nodes.
type Slot struct {
	ID    string `json:"id"`
	Label string `json:"label"`
}

// Group describes a repeatable structure with its own slots.
type Group struct {
	ID    string `json:"id"`
	Label string `json:"label"`
	Slots []Slot `json:"slots"`
}

// Property describes one supported component property.
type Property struct {
	Key          string          `json:"key"`
	Label        string          `json:"label"`
	Type         string          `json:"type"`
	DefaultValue json.RawMessage `json:"defaultValue"`
	Options      []string        `json:"options,omitempty"`
	Min          *float64        `json:"min,omitempty"`
	Max          *float64        `json:"max,omitempty"`
}

var (
	ErrUnknownComponent = errors.New("unknown component type")
	ErrInvalidProps     = errors.New("invalid component properties")
)

// Snapshot returns a copy of the complete frontend component catalog as JSON.
func Snapshot() json.RawMessage {
	return json.RawMessage([]byte(catalogJSON))
}

// Find returns a copy of a component definition.
func Find(id string) (Definition, bool, error) {
	items, err := allDefinitions()
	if err != nil {
		return Definition{}, false, err
	}
	definition, ok := items[id]
	if !ok {
		return Definition{}, false, nil
	}
	definition.Properties = append([]Property(nil), definition.Properties...)
	definition.Slots = append([]Slot(nil), definition.Slots...)
	definition.Groups = append([]Group(nil), definition.Groups...)
	for index := range definition.Groups {
		definition.Groups[index].Slots = append([]Slot(nil), definition.Groups[index].Slots...)
	}
	for index := range definition.Properties {
		property := &definition.Properties[index]
		property.DefaultValue = append(json.RawMessage(nil), property.DefaultValue...)
		property.Options = append([]string(nil), property.Options...)
		if property.Min != nil {
			value := *property.Min
			property.Min = &value
		}
		if property.Max != nil {
			value := *property.Max
			property.Max = &value
		}
	}
	return definition, true, nil
}

// HasSlot reports whether a component definition exposes the named slot.
func HasSlot(definition Definition, id string) bool {
	for _, slot := range definition.Slots {
		if slot.ID == id {
			return true
		}
	}
	return false
}

// DefaultProps returns a copy of a component's catalog defaults.
func DefaultProps(id string) (map[string]json.RawMessage, error) {
	definition, ok, err := Find(id)
	if err != nil {
		return nil, err
	}
	if !ok {
		return nil, fmt.Errorf("%w %q", ErrUnknownComponent, id)
	}
	props := make(map[string]json.RawMessage, len(definition.Properties))
	for _, property := range definition.Properties {
		props[property.Key] = append(json.RawMessage(nil), property.DefaultValue...)
	}
	return props, nil
}

// ValidateProps checks property names and values against the editor catalog.
func ValidateProps(id string, props map[string]json.RawMessage) error {
	items, err := allDefinitions()
	if err != nil {
		return err
	}
	definition, ok := items[id]
	if !ok {
		return fmt.Errorf("%w %q", ErrUnknownComponent, id)
	}
	allowed := make(map[string]Property, len(definition.Properties))
	for _, property := range definition.Properties {
		allowed[property.Key] = property
	}
	for key, value := range props {
		property, exists := allowed[key]
		if !exists {
			return fmt.Errorf("%w: component %q has no property %q", ErrInvalidProps, id, key)
		}
		if err := validatePropertyValue(property, value); err != nil {
			return fmt.Errorf("%w: %s: %w", ErrInvalidProps, key, err)
		}
	}
	return nil
}

func allDefinitions() (map[string]Definition, error) {
	definitionsOnce.Do(func() {
		var catalog struct {
			Components []Definition `json:"components"`
		}
		if err := json.Unmarshal([]byte(catalogJSON), &catalog); err != nil {
			definitionsErr = fmt.Errorf("decode embedded component catalog: %w", err)
			return
		}
		definitions = make(map[string]Definition, len(catalog.Components))
		for _, definition := range catalog.Components {
			if definition.ID == "" {
				definitionsErr = errors.New("embedded component catalog contains an empty ID")
				return
			}
			if _, exists := definitions[definition.ID]; exists {
				definitionsErr = fmt.Errorf("embedded component catalog contains duplicate ID %q", definition.ID)
				return
			}
			definitions[definition.ID] = definition
		}
	})
	return definitions, definitionsErr
}

func validatePropertyValue(property Property, raw json.RawMessage) error {
	if len(raw) == 0 || !json.Valid(raw) {
		return errors.New("must be valid JSON")
	}
	switch property.Type {
	case "text", "select":
		var value string
		if err := json.Unmarshal(raw, &value); err != nil {
			return errors.New("must be a string")
		}
		if property.Type == "select" {
			for _, option := range property.Options {
				if value == option {
					return nil
				}
			}
			return errors.New("must match one of the catalog options")
		}
		return nil
	case "number":
		var value float64
		if err := json.Unmarshal(raw, &value); err != nil || math.IsNaN(value) || math.IsInf(value, 0) {
			return errors.New("must be a finite number")
		}
		if property.Min != nil && value < *property.Min {
			return fmt.Errorf("must be at least %g", *property.Min)
		}
		if property.Max != nil && value > *property.Max {
			return fmt.Errorf("must be at most %g", *property.Max)
		}
		return nil
	case "boolean":
		var value bool
		if err := json.Unmarshal(raw, &value); err != nil {
			return errors.New("must be a boolean")
		}
		return nil
	default:
		return fmt.Errorf("unknown catalog property type %q", property.Type)
	}
}
