// Package componentcatalog embeds the component catalog shared with the web editor.
package componentcatalog

import (
	_ "embed"
	"encoding/json"
)

// catalogJSON is generated from the frontend catalog at build time.
//go:embed catalog.json
var catalogJSON string

// Snapshot returns a copy of the complete frontend component catalog as JSON.
func Snapshot() json.RawMessage {
	return json.RawMessage([]byte(catalogJSON))
}
