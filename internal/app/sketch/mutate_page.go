/*
 *  Copyright (c) 2026 Mikhail Knyazhev <markus621@yandex.com>. All rights reserved.
 *  Use of this source code is governed by a GPL-3.0 license that can be found in the LICENSE file.
 */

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
	MutationAdd         MutationKind = "add"
	MutationUpdate      MutationKind = "update"
	MutationMove        MutationKind = "move"
	MutationDelete      MutationKind = "delete"
	MutationGroupAdd    MutationKind = "group-add"
	MutationGroupDelete MutationKind = "group-delete"
	MutationGroupMove   MutationKind = "group-move"
)

// PageMutation describes one atomic tree operation.
type PageMutation struct {
	Kind          MutationKind
	NodeID        string
	ComponentType string
	ParentID      string
	SlotID        string
	GroupType     string
	GroupID       string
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
	case MutationGroupAdd:
		return addGroup(page, mutation)
	case MutationGroupDelete:
		return deleteGroup(page, mutation)
	case MutationGroupMove:
		return moveGroup(page, mutation)
	default:
		return fmt.Errorf("unsupported operation %q", mutation.Kind)
	}
}

func validateMutationShape(mutation PageMutation) error {
	switch mutation.Kind {
	case MutationAdd:
		return validateAddMutation(mutation)
	case MutationUpdate:
		return validateUpdateMutation(mutation)
	case MutationMove:
		return validateMoveMutation(mutation)
	case MutationDelete:
		return validateDeleteMutation(mutation)
	case MutationGroupAdd:
		return validateGroupAddMutation(mutation)
	case MutationGroupDelete, MutationGroupMove:
		return validateGroupReorderMutation(mutation)
	default:
		return fmt.Errorf("unsupported operation %q", mutation.Kind)
	}
}

func validateAddMutation(mutation PageMutation) error {
	if mutation.NodeID == "" || mutation.ComponentType == "" {
		return errors.New("add requires nodeId and componentType")
	}
	if mutation.ParentID == "" && (mutation.SlotID != "" || mutation.GroupType != "" || mutation.GroupID != "") {
		return errors.New("root add cannot set slot or group placement")
	}
	return nil
}

func validateUpdateMutation(mutation PageMutation) error {
	if mutation.NodeID == "" {
		return errors.New("update requires nodeId")
	}
	if mutation.ComponentType != "" || mutation.ParentID != "" || mutation.SlotID != "" || mutation.GroupType != "" || mutation.GroupID != "" || mutation.Index != nil {
		return errors.New("update does not accept componentType, parent, slot, group, or index")
	}
	if len(mutation.Props) == 0 && mutation.Layout == nil {
		return errors.New("update requires properties or layout")
	}
	return nil
}

func validateMoveMutation(mutation PageMutation) error {
	if mutation.NodeID == "" {
		return errors.New("move requires nodeId")
	}
	if mutation.ComponentType != "" || len(mutation.Props) > 0 || mutation.Layout != nil {
		return errors.New("move accepts only nodeId, parent, slot, group, and index")
	}
	return nil
}

func validateDeleteMutation(mutation PageMutation) error {
	if mutation.NodeID == "" {
		return errors.New("delete requires nodeId")
	}
	if mutation.ComponentType != "" || mutation.ParentID != "" || mutation.SlotID != "" || mutation.GroupType != "" || mutation.GroupID != "" || mutation.Index != nil || len(mutation.Props) > 0 || mutation.Layout != nil {
		return errors.New("delete accepts only nodeId")
	}
	return nil
}

func validateGroupAddMutation(mutation PageMutation) error {
	if mutation.NodeID == "" || mutation.GroupType == "" || mutation.GroupID == "" {
		return errors.New("group-add requires parent nodeId, groupType, and groupId")
	}
	if hasComponentOperationFields(mutation) {
		return errors.New("group-add does not accept component, parent, slot, properties, or layout")
	}
	return nil
}

func validateGroupReorderMutation(mutation PageMutation) error {
	if mutation.NodeID == "" || mutation.GroupType == "" || mutation.GroupID == "" {
		return fmt.Errorf("%s requires parent nodeId, groupType, and groupId", mutation.Kind)
	}
	if hasComponentOperationFields(mutation) {
		return fmt.Errorf("%s does not accept component, parent, slot, properties, or layout", mutation.Kind)
	}
	if mutation.Kind == MutationGroupDelete && mutation.Index != nil {
		return errors.New("group-delete does not accept index")
	}
	return nil
}

func hasComponentOperationFields(mutation PageMutation) bool {
	return mutation.ComponentType != "" || mutation.ParentID != "" || mutation.SlotID != "" || len(mutation.Props) > 0 || mutation.Layout != nil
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
		Children: []documents.Node{},
	}
	if mutation.Layout != nil {
		node.Layout = *mutation.Layout
	}
	completeContainerLayout(&node)
	siblings, placement, err := insertionTarget(page, mutation.ParentID, mutation.SlotID, mutation.GroupType, mutation.GroupID)
	if err != nil {
		return err
	}
	node.Slot = placement.slotID
	node.GroupType = placement.groupType
	node.GroupID = placement.groupID
	position, err := insertionIndex(mutation.Index, len(*siblings))
	if err != nil {
		return err
	}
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
	completeContainerLayout(location.node)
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
	siblings, placement, err := insertionTarget(page, mutation.ParentID, mutation.SlotID, mutation.GroupType, mutation.GroupID)
	if err != nil {
		return err
	}
	position, err := insertionIndex(mutation.Index, len(*siblings))
	if err != nil {
		return err
	}
	sameParent := (source.parent == nil && mutation.ParentID == "") || (source.parent != nil && source.parent.ID == mutation.ParentID)
	if sameParent && source.index == position && moved.Slot == placement.slotID && moved.GroupType == placement.groupType && moved.GroupID == placement.groupID {
		return errors.New("node is already at the requested location")
	}
	moved.Slot = placement.slotID
	moved.GroupType = placement.groupType
	moved.GroupID = placement.groupID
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

func addGroup(page *documents.Page, mutation PageMutation) error {
	parent := findNode(&page.Nodes, mutation.NodeID, nil)
	if parent == nil {
		return fmt.Errorf("parent node %q was not found", mutation.NodeID)
	}
	definition, ok, err := componentcatalog.Find(parent.node.Type)
	if err != nil {
		return err
	}
	if !ok {
		return fmt.Errorf("%w %q", componentcatalog.ErrUnknownComponent, parent.node.Type)
	}
	if !hasGroupType(definition, mutation.GroupType) {
		return fmt.Errorf("component %q has no repeatable group %q", parent.node.Type, mutation.GroupType)
	}
	if parent.node.Groups == nil {
		parent.node.Groups = make(map[string][]documents.NodeGroup)
	}
	groups := parent.node.Groups[mutation.GroupType]
	for _, existing := range groups {
		if existing.ID == mutation.GroupID {
			return fmt.Errorf("group %q already exists in %q", mutation.GroupID, mutation.GroupType)
		}
	}
	index, err := insertionIndex(mutation.Index, len(groups))
	if err != nil {
		return err
	}
	groups = append(groups, documents.NodeGroup{})
	copy(groups[index+1:], groups[index:])
	groups[index] = documents.NodeGroup{ID: mutation.GroupID}
	parent.node.Groups[mutation.GroupType] = groups
	return nil
}

func deleteGroup(page *documents.Page, mutation PageMutation) error {
	parent := findNode(&page.Nodes, mutation.NodeID, nil)
	if parent == nil {
		return fmt.Errorf("parent node %q was not found", mutation.NodeID)
	}
	groups, exists := parent.node.Groups[mutation.GroupType]
	if !exists {
		return fmt.Errorf("group type %q was not found", mutation.GroupType)
	}
	index := findGroupIndex(groups, mutation.GroupID)
	if index < 0 {
		return fmt.Errorf("group %q was not found", mutation.GroupID)
	}
	parent.node.Groups[mutation.GroupType] = append(groups[:index], groups[index+1:]...)
	children := parent.node.Children[:0]
	for _, child := range parent.node.Children {
		if child.GroupType == mutation.GroupType && child.GroupID == mutation.GroupID {
			continue
		}
		children = append(children, child)
	}
	parent.node.Children = children
	if len(parent.node.Groups[mutation.GroupType]) == 0 {
		delete(parent.node.Groups, mutation.GroupType)
	}
	return nil
}

func moveGroup(page *documents.Page, mutation PageMutation) error {
	parent := findNode(&page.Nodes, mutation.NodeID, nil)
	if parent == nil {
		return fmt.Errorf("parent node %q was not found", mutation.NodeID)
	}
	groups := parent.node.Groups[mutation.GroupType]
	from := findGroupIndex(groups, mutation.GroupID)
	if from < 0 {
		return fmt.Errorf("group %q was not found", mutation.GroupID)
	}
	group := groups[from]
	groups = append(groups[:from], groups[from+1:]...)
	to, err := insertionIndex(mutation.Index, len(groups))
	if err != nil {
		return err
	}
	if from == to {
		return errors.New("group is already at the requested location")
	}
	groups = append(groups, documents.NodeGroup{})
	copy(groups[to+1:], groups[to:])
	groups[to] = group
	parent.node.Groups[mutation.GroupType] = groups
	return nil
}

func findGroupIndex(groups []documents.NodeGroup, groupID string) int {
	for index, group := range groups {
		if group.ID == groupID {
			return index
		}
	}
	return -1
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

type nodePlacement struct {
	slotID    string
	groupType string
	groupID   string
}

func insertionTarget(page *documents.Page, parentID, slotID, groupType, groupID string) (*[]documents.Node, nodePlacement, error) {
	if parentID == "" {
		if slotID != "" || groupType != "" || groupID != "" {
			return nil, nodePlacement{}, errors.New("root placement cannot specify slot or group")
		}
		return &page.Nodes, nodePlacement{}, nil
	}
	parent := findNode(&page.Nodes, parentID, nil)
	if parent == nil {
		return nil, nodePlacement{}, fmt.Errorf("parent node %q was not found", parentID)
	}
	definition, ok, err := componentcatalog.Find(parent.node.Type)
	if err != nil {
		return nil, nodePlacement{}, err
	}
	if !ok {
		return nil, nodePlacement{}, fmt.Errorf("%w %q", componentcatalog.ErrUnknownComponent, parent.node.Type)
	}
	if groupType == "" && groupID == "" {
		if !hasSlot(definition.Slots, slotID) {
			return nil, nodePlacement{}, fmt.Errorf("component %q has no slot %q", parent.node.Type, slotID)
		}
	} else {
		if groupType == "" || groupID == "" {
			return nil, nodePlacement{}, errors.New("groupType and groupId must be provided together")
		}
		groupDefinition := findGroup(definition.Groups, groupType)
		if groupDefinition == nil || !hasSlot(groupDefinition.Slots, slotID) {
			return nil, nodePlacement{}, fmt.Errorf("component %q group %q has no slot %q", parent.node.Type, groupType, slotID)
		}
		if findGroupIndex(parent.node.Groups[groupType], groupID) < 0 {
			return nil, nodePlacement{}, fmt.Errorf("group %q of type %q was not found", groupID, groupType)
		}
	}
	return &parent.node.Children, nodePlacement{slotID: slotID, groupType: groupType, groupID: groupID}, nil
}

func hasSlot(slots []componentcatalog.Slot, slotID string) bool {
	for _, slot := range slots {
		if slot.ID == slotID {
			return true
		}
	}
	return false
}

func findGroup(groups []componentcatalog.Group, groupType string) *componentcatalog.Group {
	for index := range groups {
		if groups[index].ID == groupType {
			return &groups[index]
		}
	}
	return nil
}

func hasGroupType(definition componentcatalog.Definition, groupType string) bool {
	return findGroup(definition.Groups, groupType) != nil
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

func completeContainerLayout(node *documents.Node) {
	if node.Type != "flex" && node.Type != "grid" {
		return
	}
	if node.Type == "flex" && node.Layout.Direction == "" {
		node.Layout.Direction = documents.FlowColumn
	}
	if node.Layout.Gap == nil {
		node.Layout.Gap = &documents.Dimension{Value: 1, Unit: documents.UnitEM}
	}
	if node.Layout.Padding == nil {
		node.Layout.Padding = &documents.Insets{
			Top:    documents.Dimension{Value: 1, Unit: documents.UnitEM},
			Right:  documents.Dimension{Value: 1, Unit: documents.UnitEM},
			Bottom: documents.Dimension{Value: 1, Unit: documents.UnitEM},
			Left:   documents.Dimension{Value: 1, Unit: documents.UnitEM},
		}
	}
	if node.Layout.AlignItems == "" {
		node.Layout.AlignItems = documents.AlignStretch
	}
	if node.Layout.JustifyContent == "" {
		node.Layout.JustifyContent = documents.JustifyStart
	}
}
