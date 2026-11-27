package sketch

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"

	"github.com/arwos/sketchbox/internal/services/componentcatalog"
	"github.com/arwos/sketchbox/internal/services/documents"
)

const maximumPageMutations = 100

var ErrInvalidMutation = errors.New("invalid page mutation")

// MutationKind identifies one operation in an atomic page mutation.
type MutationKind string

const (
	MutationAdd    MutationKind = "add"
	MutationUpdate MutationKind = "update"
	MutationMove   MutationKind = "move"
	MutationDelete MutationKind = "delete"
)

// PageMutation describes one atomic tree operation.
type PageMutation struct {
	Kind          MutationKind
	NodeID        string
	ComponentType string
	ParentID      string
	Index         *int
	Props         map[string]json.RawMessage
	Layout        *documents.Layout
}

// MutatePage applies one or more tree operations and saves exactly once.
func (c *Controller) MutatePage(ctx context.Context, pageID string, expectedRevision uint64, mutations []PageMutation) (documents.Page, error) {
	return c.MutatePageFrom(ctx, pageID, expectedRevision, mutations, "mcp")
}

// MutatePageFrom applies atomic tree operations, persists once, and publishes.
func (c *Controller) MutatePageFrom(ctx context.Context, pageID string, expectedRevision uint64, mutations []PageMutation, source string) (documents.Page, error) {
	if ctx == nil {
		ctx = context.Background()
	}
	if err := ctx.Err(); err != nil {
		return documents.Page{}, err
	}
	if expectedRevision == 0 {
		return documents.Page{}, fmt.Errorf("%w: expectedRevision must be greater than zero", ErrInvalidMutation)
	}
	if len(mutations) == 0 || len(mutations) > maximumPageMutations {
		return documents.Page{}, fmt.Errorf("%w: operations must contain between 1 and %d items", ErrInvalidMutation, maximumPageMutations)
	}
	page, err := c.LoadPage(pageID)
	if err != nil {
		return documents.Page{}, err
	}
	if page.Revision != expectedRevision {
		return documents.Page{}, documents.ErrRevisionConflict
	}
	for index, mutation := range mutations {
		if err := ctx.Err(); err != nil {
			return documents.Page{}, err
		}
		if err := applyMutation(&page, mutation); err != nil {
			return documents.Page{}, fmt.Errorf("%w: operations[%d]: %w", ErrInvalidMutation, index, err)
		}
	}
	if err := ctx.Err(); err != nil {
		return documents.Page{}, err
	}
	return c.SavePageFrom(page.ID, page, source)
}

func applyMutation(page *documents.Page, mutation PageMutation) error {
	if err := validateMutationShape(mutation); err != nil {
		return err
	}
	switch mutation.Kind {
	case MutationAdd:
		return addNode(page, mutation)
	case MutationUpdate:
		return updateNode(page, mutation)
	case MutationMove:
		return moveNode(page, mutation)
	case MutationDelete:
		return deleteNode(page, mutation.NodeID)
	default:
		return fmt.Errorf("unsupported operation %q", mutation.Kind)
	}
}

func validateMutationShape(mutation PageMutation) error {
	switch mutation.Kind {
	case MutationAdd:
		if mutation.NodeID == "" || mutation.ComponentType == "" {
			return errors.New("add requires nodeId and componentType")
		}
	case MutationUpdate:
		if mutation.NodeID == "" {
			return errors.New("update requires nodeId")
		}
		if mutation.ComponentType != "" || mutation.ParentID != "" || mutation.Index != nil {
			return errors.New("update does not accept componentType, parentId, or index")
		}
		if len(mutation.Props) == 0 && mutation.Layout == nil {
			return errors.New("update requires properties or layout")
		}
	case MutationMove:
		if mutation.NodeID == "" {
			return errors.New("move requires nodeId")
		}
		if mutation.ComponentType != "" || len(mutation.Props) > 0 || mutation.Layout != nil {
			return errors.New("move accepts only nodeId, parentId, and index")
		}
	case MutationDelete:
		if mutation.NodeID == "" {
			return errors.New("delete requires nodeId")
		}
		if mutation.ComponentType != "" || mutation.ParentID != "" || mutation.Index != nil || len(mutation.Props) > 0 || mutation.Layout != nil {
			return errors.New("delete accepts only nodeId")
		}
	default:
		return fmt.Errorf("unsupported operation %q", mutation.Kind)
	}
	return nil
}

func addNode(page *documents.Page, mutation PageMutation) error {
	props, err := componentcatalog.DefaultProps(mutation.ComponentType)
	if err != nil {
		return err
	}
	for key, value := range mutation.Props {
		props[key] = append(json.RawMessage(nil), value...)
	}
	if err := componentcatalog.ValidateProps(mutation.ComponentType, props); err != nil {
		return err
	}
	node := documents.Node{
		ID:       mutation.NodeID,
		Type:     mutation.ComponentType,
		Props:    props,
		Layout:   documents.Layout{},
		Children: []documents.Node{},
	}
	if mutation.Layout != nil {
		node.Layout = *mutation.Layout
	}
	parent, siblings, err := insertionTarget(page, mutation.ParentID)
	if err != nil {
		return err
	}
	position, err := insertionIndex(mutation.Index, len(*siblings))
	if err != nil {
		return err
	}
	prepareNodeForParent(&node, parentLayout(parent), position)
	insertNode(siblings, position, node)
	return nil
}

func updateNode(page *documents.Page, mutation PageMutation) error {
	location := findNode(&page.Nodes, mutation.NodeID, nil)
	if location == nil {
		return fmt.Errorf("node %q was not found", mutation.NodeID)
	}
	if len(mutation.Props) > 0 {
		if location.node.Props == nil {
			location.node.Props = make(map[string]json.RawMessage)
		}
		for key, value := range mutation.Props {
			location.node.Props[key] = append(json.RawMessage(nil), value...)
		}
	}
	if mutation.Layout != nil {
		location.node.Layout = *mutation.Layout
	}
	prepareNodeForParent(location.node, parentLayout(location.parent), location.index)
	if location.node.Layout.AutoLayout {
		completeAutoLayout(&location.node.Layout)
	}
	if mutation.Layout != nil {
		for index := range location.node.Children {
			prepareNodeForParent(&location.node.Children[index], &location.node.Layout, index)
		}
	}
	return nil
}

func moveNode(page *documents.Page, mutation PageMutation) error {
	if mutation.NodeID == "" {
		return errors.New("nodeId is required for move")
	}
	source := findNode(&page.Nodes, mutation.NodeID, nil)
	if source == nil {
		return fmt.Errorf("node %q was not found", mutation.NodeID)
	}
	if mutation.ParentID == mutation.NodeID || containsNode(*source.node, mutation.ParentID) {
		return errors.New("a node cannot be moved into itself or its descendants")
	}
	moved := *source.node
	*source.siblings = append((*source.siblings)[:source.index], (*source.siblings)[source.index+1:]...)
	parent, siblings, err := insertionTarget(page, mutation.ParentID)
	if err != nil {
		return err
	}
	position, err := insertionIndex(mutation.Index, len(*siblings))
	if err != nil {
		return err
	}
	if source.parent != nil && source.parent.ID == mutation.ParentID && source.index == position {
		return errors.New("node is already at the requested location")
	}
	if source.parent == nil && mutation.ParentID == "" && source.index == position {
		return errors.New("node is already at the requested location")
	}
	prepareNodeForParent(&moved, parentLayout(parent), position)
	insertNode(siblings, position, moved)
	return nil
}

func deleteNode(page *documents.Page, nodeID string) error {
	location := findNode(&page.Nodes, nodeID, nil)
	if location == nil {
		return fmt.Errorf("node %q was not found", nodeID)
	}
	*location.siblings = append((*location.siblings)[:location.index], (*location.siblings)[location.index+1:]...)
	return nil
}

type nodeLocation struct {
	node     *documents.Node
	parent   *documents.Node
	siblings *[]documents.Node
	index    int
}

func findNode(nodes *[]documents.Node, id string, parent *documents.Node) *nodeLocation {
	for index := range *nodes {
		node := &(*nodes)[index]
		if node.ID == id {
			return &nodeLocation{node: node, parent: parent, siblings: nodes, index: index}
		}
		if found := findNode(&node.Children, id, node); found != nil {
			return found
		}
	}
	return nil
}

func containsNode(node documents.Node, id string) bool {
	for _, child := range node.Children {
		if child.ID == id || containsNode(child, id) {
			return true
		}
	}
	return false
}

func insertionTarget(page *documents.Page, parentID string) (*documents.Node, *[]documents.Node, error) {
	if parentID == "" {
		return nil, &page.Nodes, nil
	}
	parent := findNode(&page.Nodes, parentID, nil)
	if parent == nil {
		return nil, nil, fmt.Errorf("parent node %q was not found", parentID)
	}
	definition, ok, err := componentcatalog.Find(parent.node.Type)
	if err != nil {
		return nil, nil, err
	}
	if !ok {
		return nil, nil, fmt.Errorf("%w %q", componentcatalog.ErrUnknownComponent, parent.node.Type)
	}
	if !definition.AcceptsChildren {
		return nil, nil, fmt.Errorf("component %q does not accept children", parent.node.Type)
	}
	return parent.node, &parent.node.Children, nil
}

func insertionIndex(requested *int, length int) (int, error) {
	if requested == nil {
		return length, nil
	}
	if *requested < 0 || *requested > length {
		return 0, fmt.Errorf("index must be between 0 and %d", length)
	}
	return *requested, nil
}

func insertNode(nodes *[]documents.Node, index int, node documents.Node) {
	*nodes = append(*nodes, documents.Node{})
	copy((*nodes)[index+1:], (*nodes)[index:])
	(*nodes)[index] = node
}

func parentLayout(parent *documents.Node) *documents.Layout {
	if parent == nil {
		return nil
	}
	return &parent.Layout
}

func prepareNodeForParent(node *documents.Node, parentLayout *documents.Layout, index int) {
	if parentLayout != nil && parentLayout.AutoLayout {
		clearPosition(&node.Layout)
	} else {
		if node.Layout.X == nil {
			node.Layout.X = &documents.Dimension{Value: 0, Unit: documents.UnitPercent}
		}
		if node.Layout.Y == nil {
			node.Layout.Y = &documents.Dimension{Value: float64(index * 12), Unit: documents.UnitEM}
		}
		if node.Layout.Width == nil {
			node.Layout.Width = &documents.Dimension{Value: 100, Unit: documents.UnitPercent}
		}
		if node.Layout.Height == nil {
			node.Layout.Height = &documents.Dimension{Value: 10, Unit: documents.UnitEM}
		}
	}
	if node.Layout.AutoLayout {
		completeAutoLayout(&node.Layout)
	}
}

func completeAutoLayout(layout *documents.Layout) {
	if layout.Direction == "" {
		layout.Direction = documents.FlowColumn
	}
	if layout.Gap == nil {
		layout.Gap = &documents.Dimension{Value: 1, Unit: documents.UnitEM}
	}
	if layout.Padding == nil {
		layout.Padding = &documents.Insets{
			Top:    documents.Dimension{Value: 1, Unit: documents.UnitEM},
			Right:  documents.Dimension{Value: 1, Unit: documents.UnitEM},
			Bottom: documents.Dimension{Value: 1, Unit: documents.UnitEM},
			Left:   documents.Dimension{Value: 1, Unit: documents.UnitEM},
		}
	}
	if layout.AlignItems == "" {
		layout.AlignItems = documents.AlignStretch
	}
	if layout.JustifyContent == "" {
		layout.JustifyContent = documents.JustifyStart
	}
}

func clearPosition(layout *documents.Layout) {
	layout.X = nil
	layout.Y = nil
}
