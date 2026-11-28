export type ComponentCategoryID =
  | "layout-blocks"
  | "actions"
  | "data-display"
  | "feedback"
  | "forms"
  | "layout"
  | "navigation"
  | "overlays"
  | "text-media";

export type ComponentPropertyValue = string | number | boolean;

export type ComponentProperty =
  | {
      key: string;
      label: string;
      type: "text";
      defaultValue: string;
    }
  | {
      key: string;
      label: string;
      type: "select";
      defaultValue: string;
      options: readonly string[];
    }
  | {
      key: string;
      label: string;
      type: "number";
      defaultValue: number;
      min?: number;
      max?: number;
      step?: number;
    }
  | {
      key: string;
      label: string;
      type: "boolean";
      defaultValue: boolean;
    };

export interface ComponentDefinition {
  id: string;
  displayName: string;
  category: ComponentCategoryID;
  acceptsChildren: boolean;
  properties: readonly ComponentProperty[];
  slots: readonly ComponentSlotDefinition[];
  groups: readonly ComponentGroupDefinition[];
  defaultSlot: string;
  defaultGroupType: string;
  defaultWidth: "fill" | "fit";
}

export interface ComponentSlotDefinition {
  id: string;
  label: string;
}

export interface ComponentGroupDefinition {
  id: string;
  label: string;
  slots: readonly ComponentSlotDefinition[];
}

export interface ComponentCategory {
  id: ComponentCategoryID;
  displayName: string;
}

const text = (key: string, label: string, defaultValue: string): ComponentProperty => ({
  key,
  label,
  type: "text",
  defaultValue,
});

const select = (
  key: string,
  label: string,
  defaultValue: string,
  options: readonly string[],
): ComponentProperty => ({
  key,
  label,
  type: "select",
  defaultValue,
  options,
});

const number = (
  key: string,
  label: string,
  defaultValue: number,
  min?: number,
  max?: number,
  step?: number,
): ComponentProperty => ({
  key,
  label,
  type: "number",
  defaultValue,
  min,
  max,
  step,
});

const boolean = (key: string, label: string, defaultValue: boolean): ComponentProperty => ({
  key,
  label,
  type: "boolean",
  defaultValue,
});

export const componentCatalogSnapshot = {
  version: 2,
  source: "https://ui.shadcn.com/docs/components",
  capturedAt: "2026-11-27",
  scope: "All Components section; AI Elements patterns, blocks, and community registry items are excluded.",
} as const;

export const componentCategories: readonly ComponentCategory[] = [
  { id: "layout-blocks", displayName: "Layout Blocks" },
  { id: "actions", displayName: "Actions" },
  { id: "data-display", displayName: "Data Display" },
  { id: "feedback", displayName: "Feedback" },
  { id: "forms", displayName: "Forms" },
  { id: "layout", displayName: "Layout" },
  { id: "navigation", displayName: "Navigation" },
  { id: "overlays", displayName: "Overlays" },
  { id: "text-media", displayName: "Text & Media" },
];

const catalogDefinitions: readonly Omit<ComponentDefinition, "acceptsChildren" | "slots" | "groups" | "defaultSlot" | "defaultGroupType" | "defaultWidth">[] = [
  {
    id: "accordion",
    displayName: "Accordion",
    category: "layout",
    properties: [number("itemCount", "Items", 3, 1, 8), number("expandedIndex", "Expanded item", 0, 0, 7)],
  },
  {
    id: "alert",
    displayName: "Alert",
    category: "feedback",
    properties: [
      text("title", "Title", "Heads up"),
      text("description", "Description", "This is an alert message."),
      select("variant", "Variant", "default", ["default", "destructive"]),
    ],
  },
  {
    id: "alert-dialog",
    displayName: "Alert Dialog",
    category: "overlays",
    properties: [
      text("title", "Title", "Are you sure?"),
      text("description", "Description", "This action cannot be undone."),
      text("actionLabel", "Action label", "Continue"),
      text("cancelLabel", "Cancel label", "Cancel"),
    ],
  },
  {
    id: "aspect-ratio",
    displayName: "Aspect Ratio",
    category: "layout",
    properties: [number("ratio", "Ratio", 1.7778, 0.25, 4, 0.01)],
  },
  {
    id: "attachment",
    displayName: "Attachment",
    category: "text-media",
    properties: [
      text("fileName", "File name", "design-brief.pdf"),
      text("fileSize", "File size", "2.4 MB"),
      select("status", "Status", "uploaded", ["uploading", "uploaded", "error"]),
    ],
  },
  {
    id: "avatar",
    displayName: "Avatar",
    category: "data-display",
    properties: [
      text("initials", "Initials", "JD"),
      select("size", "Size", "default", ["sm", "default", "lg"]),
    ],
  },
  {
    id: "badge",
    displayName: "Badge",
    category: "feedback",
    properties: [
      text("text", "Text", "Badge"),
      select("variant", "Variant", "default", ["default", "secondary", "destructive", "outline"]),
    ],
  },
  {
    id: "breadcrumb",
    displayName: "Breadcrumb",
    category: "navigation",
    properties: [number("itemCount", "Items", 3, 1, 7), text("currentLabel", "Current page", "Current page")],
  },
  {
    id: "bubble",
    displayName: "Bubble",
    category: "text-media",
    properties: [
      text("text", "Text", "A message from the user."),
      select("role", "Role", "user", ["user", "assistant"]),
    ],
  },
  {
    id: "button",
    displayName: "Button",
    category: "actions",
    properties: [
      text("text", "Text", "Button"),
      select("variant", "Variant", "default", ["default", "secondary", "destructive", "outline", "ghost", "link"]),
      select("size", "Size", "default", ["default", "sm", "lg", "icon", "icon-sm", "icon-lg"]),
      boolean("disabled", "Disabled", false),
    ],
  },
  {
    id: "button-group",
    displayName: "Button Group",
    category: "actions",
    properties: [
      select("orientation", "Orientation", "horizontal", ["horizontal", "vertical"]),
      number("itemCount", "Buttons", 2, 2, 6),
    ],
  },
  {
    id: "calendar",
    displayName: "Calendar",
    category: "forms",
    properties: [
      text("month", "Month", "November 2026"),
      select("mode", "Selection mode", "single", ["single", "range", "multiple"]),
      text("selectedDate", "Selected date", "2026-11-27"),
    ],
  },
  {
    id: "card",
    displayName: "Card",
    category: "layout",
    properties: [
      text("title", "Title", "Card title"),
      text("description", "Description", "A short description."),
      boolean("showFooter", "Show footer", false),
    ],
  },
  {
    id: "carousel",
    displayName: "Carousel",
    category: "layout",
    properties: [
      number("itemCount", "Slides", 3, 1, 8),
      select("orientation", "Orientation", "horizontal", ["horizontal", "vertical"]),
    ],
  },
  {
    id: "chart",
    displayName: "Chart",
    category: "data-display",
    properties: [
      select("chartType", "Chart type", "bar", ["area", "bar", "line", "pie"]),
      number("dataPoints", "Data points", 5, 2, 12),
    ],
  },
  {
    id: "checkbox",
    displayName: "Checkbox",
    category: "forms",
    properties: [
      text("label", "Label", "Accept terms and conditions"),
      boolean("checked", "Checked", false),
      boolean("disabled", "Disabled", false),
    ],
  },
  {
    id: "code-block",
    displayName: "Code Block",
    category: "text-media",
    properties: [
      text("language", "Language", "typescript"),
      text("code", "Code", "const answer = 42"),
      boolean("showLineNumbers", "Show line numbers", true),
    ],
  },
  {
    id: "collapsible",
    displayName: "Collapsible",
    category: "layout",
    properties: [
      text("title", "Title", "More information"),
      text("content", "Content", "Additional details."),
      boolean("open", "Open", false),
    ],
  },
  {
    id: "combobox",
    displayName: "Combobox",
    category: "forms",
    properties: [
      text("label", "Label", "Framework"),
      text("placeholder", "Placeholder", "Select a framework..."),
      text("value", "Selected value", "React"),
      boolean("disabled", "Disabled", false),
    ],
  },
  {
    id: "command",
    displayName: "Command",
    category: "navigation",
    properties: [text("placeholder", "Placeholder", "Type a command or search..."), number("itemCount", "Items", 4, 1, 10)],
  },
  {
    id: "context-menu",
    displayName: "Context Menu",
    category: "overlays",
    properties: [text("triggerLabel", "Trigger", "Right-click here"), number("itemCount", "Menu items", 4, 1, 10)],
  },
  {
    id: "data-table",
    displayName: "Data Table",
    category: "data-display",
    properties: [
      number("columnCount", "Columns", 4, 1, 10),
      number("rowCount", "Rows", 5, 1, 20),
      boolean("showHeader", "Show header", true),
    ],
  },
  {
    id: "date-picker",
    displayName: "Date Picker",
    category: "forms",
    properties: [
      text("label", "Label", "Date"),
      text("placeholder", "Placeholder", "Pick a date"),
      text("value", "Selected date", "2026-11-27"),
      boolean("disabled", "Disabled", false),
    ],
  },
  {
    id: "dialog",
    displayName: "Dialog",
    category: "overlays",
    properties: [text("title", "Title", "Dialog title"), text("description", "Description", "Dialog description."), boolean("open", "Open", true)],
  },
  {
    id: "direction",
    displayName: "Direction",
    category: "layout",
    properties: [select("direction", "Direction", "ltr", ["ltr", "rtl"])],
  },
  {
    id: "drawer",
    displayName: "Drawer",
    category: "overlays",
    properties: [
      text("title", "Title", "Drawer title"),
      text("description", "Description", "Drawer description."),
      select("side", "Side", "bottom", ["top", "right", "bottom", "left"]),
      boolean("open", "Open", true),
    ],
  },
  {
    id: "dropdown-menu",
    displayName: "Dropdown Menu",
    category: "overlays",
    properties: [text("triggerLabel", "Trigger", "Open menu"), number("itemCount", "Menu items", 4, 1, 10), boolean("disabled", "Disabled", false)],
  },
  {
    id: "empty",
    displayName: "Empty",
    category: "layout",
    properties: [
      text("title", "Title", "No results"),
      text("description", "Description", "Try adjusting your search."),
      text("actionLabel", "Action label", "Clear filters"),
    ],
  },
  {
    id: "field",
    displayName: "Field",
    category: "forms",
    properties: [
      text("label", "Label", "Email"),
      text("description", "Description", "Enter your email address."),
      text("errorText", "Error message", "Please enter a valid email."),
      boolean("required", "Required", false),
    ],
  },
  {
    id: "flex",
    displayName: "Flex",
    category: "layout-blocks",
    properties: [],
  },
  {
    id: "grid",
    displayName: "Grid",
    category: "layout-blocks",
    properties: [number("columns", "Columns", 2, 1, 12)],
  },
  {
    id: "hover-card",
    displayName: "Hover Card",
    category: "overlays",
    properties: [text("triggerLabel", "Trigger", "@username"), text("title", "Title", "Jane Doe"), text("description", "Description", "Product designer")],
  },
  {
    id: "input",
    displayName: "Input",
    category: "forms",
    properties: [
      text("label", "Label", "Email"),
      text("placeholder", "Placeholder", "name@example.com"),
      select("type", "Type", "text", ["text", "email", "password", "search", "number"]),
      boolean("disabled", "Disabled", false),
    ],
  },
  {
    id: "input-group",
    displayName: "Input Group",
    category: "forms",
    properties: [
      text("placeholder", "Placeholder", "Search..."),
      text("prefix", "Prefix", ""),
      text("suffix", "Suffix", ""),
      boolean("disabled", "Disabled", false),
    ],
  },
  {
    id: "input-otp",
    displayName: "Input OTP",
    category: "forms",
    properties: [
      number("length", "Digits", 6, 4, 8),
      text("value", "Value", ""),
      boolean("disabled", "Disabled", false),
    ],
  },
  {
    id: "item",
    displayName: "Item",
    category: "layout",
    properties: [
      text("title", "Title", "Item title"),
      text("description", "Description", "Item description."),
      select("variant", "Variant", "default", ["default", "outline", "muted"]),
    ],
  },
  {
    id: "kbd",
    displayName: "Kbd",
    category: "text-media",
    properties: [text("keys", "Keys", "⌘ K")],
  },
  {
    id: "label",
    displayName: "Label",
    category: "forms",
    properties: [text("text", "Text", "Label"), boolean("required", "Required", false)],
  },
  {
    id: "marker",
    displayName: "Marker",
    category: "feedback",
    properties: [text("text", "Text", "New messages"), select("variant", "Variant", "default", ["default", "secondary", "destructive"])],
  },
  {
    id: "menubar",
    displayName: "Menubar",
    category: "navigation",
    properties: [number("menuCount", "Menus", 3, 1, 6), number("itemCount", "Items per menu", 3, 1, 8)],
  },
  {
    id: "message",
    displayName: "Message",
    category: "text-media",
    properties: [
      select("role", "Role", "assistant", ["user", "assistant"]),
      text("author", "Author", "Assistant"),
      text("text", "Text", "How can I help?"),
    ],
  },
  {
    id: "message-scroller",
    displayName: "Message Scroller",
    category: "text-media",
    properties: [number("messageCount", "Messages", 4, 1, 12), boolean("autoScroll", "Auto-scroll", true)],
  },
  {
    id: "native-select",
    displayName: "Native Select",
    category: "forms",
    properties: [
      text("label", "Label", "Country"),
      text("placeholder", "Placeholder", "Select an option"),
      text("value", "Selected value", "United States"),
      boolean("disabled", "Disabled", false),
    ],
  },
  {
    id: "navigation-menu",
    displayName: "Navigation Menu",
    category: "navigation",
    properties: [number("itemCount", "Items", 4, 2, 8), text("activeItem", "Active item", "Overview")],
  },
  {
    id: "pagination",
    displayName: "Pagination",
    category: "navigation",
    properties: [number("currentPage", "Current page", 2, 1, 20), number("totalPages", "Pages", 10, 1, 100)],
  },
  {
    id: "popover",
    displayName: "Popover",
    category: "overlays",
    properties: [text("triggerLabel", "Trigger", "Open popover"), text("title", "Title", "Popover title"), boolean("open", "Open", true)],
  },
  {
    id: "progress",
    displayName: "Progress",
    category: "feedback",
    properties: [number("value", "Value", 60, 0, 100), boolean("showLabel", "Show label", true)],
  },
  {
    id: "questionnaire",
    displayName: "Questionnaire",
    category: "forms",
    properties: [
      text("question", "Question", "Which option do you prefer?"),
      number("optionCount", "Options", 3, 2, 8),
      boolean("allowMultiple", "Allow multiple answers", false),
    ],
  },
  {
    id: "radio-group",
    displayName: "Radio Group",
    category: "forms",
    properties: [
      text("label", "Label", "Choose an option"),
      number("optionCount", "Options", 3, 2, 8),
      text("selectedValue", "Selected value", "option-1"),
      boolean("disabled", "Disabled", false),
    ],
  },
  {
    id: "resizable",
    displayName: "Resizable",
    category: "layout",
    properties: [
      select("direction", "Direction", "horizontal", ["horizontal", "vertical"]),
      number("panelCount", "Panels", 2, 2, 3),
    ],
  },
  {
    id: "scroll-area",
    displayName: "Scroll Area",
    category: "layout",
    properties: [number("contentLines", "Content lines", 8, 2, 30), select("orientation", "Orientation", "vertical", ["vertical", "horizontal", "both"])],
  },
  {
    id: "select",
    displayName: "Select",
    category: "forms",
    properties: [
      text("label", "Label", "Framework"),
      text("placeholder", "Placeholder", "Select a framework"),
      text("value", "Selected value", "React"),
      boolean("disabled", "Disabled", false),
    ],
  },
  {
    id: "separator",
    displayName: "Separator",
    category: "layout",
    properties: [select("orientation", "Orientation", "horizontal", ["horizontal", "vertical"])],
  },
  {
    id: "sheet",
    displayName: "Sheet",
    category: "overlays",
    properties: [
      text("title", "Title", "Sheet title"),
      text("description", "Description", "Sheet description."),
      select("side", "Side", "right", ["top", "right", "bottom", "left"]),
      boolean("open", "Open", true),
    ],
  },
  {
    id: "sidebar",
    displayName: "Sidebar",
    category: "navigation",
    properties: [
      text("title", "Title", "Workspace"),
      number("itemCount", "Navigation items", 5, 1, 12),
      text("activeItem", "Active item", "Overview"),
      select("variant", "Variant", "sidebar", ["sidebar", "floating", "inset"]),
    ],
  },
  {
    id: "skeleton",
    displayName: "Skeleton",
    category: "feedback",
    properties: [
      select("shape", "Shape", "line", ["line", "rectangle", "circle"]),
      number("count", "Items", 3, 1, 8),
    ],
  },
  {
    id: "slider",
    displayName: "Slider",
    category: "forms",
    properties: [
      number("min", "Minimum", 0),
      number("max", "Maximum", 100, 1),
      number("value", "Value", 40, 0, 100),
      boolean("disabled", "Disabled", false),
    ],
  },
  {
    id: "spinner",
    displayName: "Spinner",
    category: "feedback",
    properties: [select("size", "Size", "default", ["sm", "default", "lg"]), text("label", "Label", "Loading")],
  },
  {
    id: "switch",
    displayName: "Switch",
    category: "forms",
    properties: [text("label", "Label", "Enable notifications"), boolean("checked", "Checked", false), boolean("disabled", "Disabled", false)],
  },
  {
    id: "table",
    displayName: "Table",
    category: "data-display",
    properties: [
      text("caption", "Caption", "Recent entries"),
      number("columnCount", "Columns", 3, 1, 8),
      number("rowCount", "Rows", 4, 1, 20),
      boolean("showHeader", "Show header", true),
    ],
  },
  {
    id: "tabs",
    displayName: "Tabs",
    category: "navigation",
    properties: [number("tabCount", "Tabs", 3, 2, 8), text("activeTab", "Active tab", "tab-1")],
  },
  {
    id: "textarea",
    displayName: "Textarea",
    category: "forms",
    properties: [
      text("label", "Label", "Message"),
      text("placeholder", "Placeholder", "Type your message here."),
      number("rows", "Rows", 4, 2, 12),
      boolean("disabled", "Disabled", false),
    ],
  },
  {
    id: "toast",
    displayName: "Toast",
    category: "feedback",
    properties: [
      text("title", "Title", "Saved"),
      text("description", "Description", "Your changes have been saved."),
      select("variant", "Variant", "default", ["default", "destructive"]),
    ],
  },
  {
    id: "toggle",
    displayName: "Toggle",
    category: "actions",
    properties: [
      text("text", "Text", "Toggle"),
      select("variant", "Variant", "default", ["default", "outline"]),
      select("size", "Size", "default", ["default", "sm", "lg"]),
      boolean("pressed", "Pressed", false),
    ],
  },
  {
    id: "toggle-group",
    displayName: "Toggle Group",
    category: "actions",
    properties: [
      select("type", "Selection", "single", ["single", "multiple"]),
      select("orientation", "Orientation", "horizontal", ["horizontal", "vertical"]),
      number("itemCount", "Items", 3, 2, 8),
    ],
  },
  {
    id: "tooltip",
    displayName: "Tooltip",
    category: "overlays",
    properties: [text("triggerLabel", "Trigger", "Hover or focus"), text("content", "Content", "Helpful information")],
  },
  {
    id: "trace",
    displayName: "Trace",
    category: "feedback",
    properties: [
      text("title", "Title", "Agent activity"),
      number("stepCount", "Steps", 3, 1, 12),
      select("status", "Status", "running", ["running", "complete", "error"]),
    ],
  },
  {
    id: "typography",
    displayName: "Typography",
    category: "text-media",
    properties: [
      text("text", "Text", "Typography sample"),
      select("variant", "Variant", "p", ["h1", "h2", "h3", "p", "lead", "large", "small", "muted", "blockquote"]),
    ],
  },
];

const slot = (id: string, label: string): ComponentSlotDefinition => ({ id, label });
const group = (id: string, label: string, ...groupSlots: ComponentSlotDefinition[]): ComponentGroupDefinition => ({
  id,
  label,
  slots: groupSlots,
});

const composition: Readonly<Record<string, { slots?: readonly ComponentSlotDefinition[]; groups?: readonly ComponentGroupDefinition[] }>> = {
  accordion: { groups: [group("items", "Элементы", slot("trigger", "Заголовок"), slot("content", "Содержимое"))] },
  alert: { slots: [slot("title", "Заголовок"), slot("description", "Описание")] },
  "alert-dialog": { slots: [slot("trigger", "Триггер"), slot("title", "Заголовок"), slot("description", "Описание"), slot("actions", "Действия")] },
  "aspect-ratio": { slots: [slot("content", "Содержимое")] },
  breadcrumb: { groups: [group("items", "Элементы", slot("content", "Содержимое"))] },
  "button-group": { slots: [slot("children", "Кнопки")] },
  card: { slots: [slot("header", "Заголовок"), slot("content", "Содержимое"), slot("footer", "Подвал")] },
  carousel: { slots: [slot("controls", "Управление")], groups: [group("slides", "Слайды", slot("content", "Содержимое"))] },
  collapsible: { slots: [slot("trigger", "Триггер"), slot("content", "Содержимое")] },
  command: { slots: [slot("input", "Поиск"), slot("empty", "Пустое состояние"), slot("footer", "Подвал")], groups: [group("items", "Результаты", slot("content", "Результат"))] },
  combobox: { slots: [slot("label", "Метка"), slot("trigger", "Поле выбора")], groups: [group("options", "Варианты", slot("content", "Вариант"))] },
  "context-menu": { slots: [slot("trigger", "Триггер")], groups: [group("items", "Пункты меню", slot("content", "Пункт"))] },
  "data-table": { slots: [slot("toolbar", "Панель действий"), slot("table", "Таблица"), slot("pagination", "Пагинация")] },
  "date-picker": { slots: [slot("trigger", "Триггер"), slot("calendar", "Календарь")] },
  dialog: { slots: [slot("trigger", "Триггер"), slot("header", "Заголовок"), slot("content", "Содержимое"), slot("footer", "Действия")] },
  direction: { slots: [slot("content", "Содержимое")] },
  drawer: { slots: [slot("trigger", "Триггер"), slot("header", "Заголовок"), slot("content", "Содержимое"), slot("footer", "Действия")] },
  "dropdown-menu": { slots: [slot("trigger", "Триггер")], groups: [group("items", "Пункты меню", slot("content", "Пункт"))] },
  empty: { slots: [slot("icon", "Иконка"), slot("content", "Содержимое"), slot("action", "Действие")] },
  field: { slots: [slot("label", "Метка"), slot("control", "Поле"), slot("description", "Описание"), slot("message", "Сообщение")] },
  flex: { slots: [slot("children", "Элементы")] },
  grid: { slots: [slot("children", "Ячейки")] },
  "hover-card": { slots: [slot("trigger", "Триггер"), slot("content", "Содержимое")] },
  "input-group": { slots: [slot("prefix", "Префикс"), slot("control", "Поле"), slot("suffix", "Суффикс")] },
  "input-otp": { slots: [slot("separator", "Разделитель")], groups: [group("slots", "Ячейки кода", slot("content", "Ячейка"))] },
  item: { slots: [slot("leading", "Начало"), slot("content", "Содержимое"), slot("trailing", "Конец")] },
  menubar: { groups: [group("menus", "Меню", slot("trigger", "Триггер"), slot("items", "Пункты"))] },
  "message-scroller": { groups: [group("messages", "Сообщения", slot("content", "Сообщение"))] },
  "navigation-menu": { groups: [group("items", "Пункты навигации", slot("trigger", "Триггер"), slot("content", "Содержимое"))] },
  pagination: { groups: [group("pages", "Страницы", slot("content", "Номер страницы"))] },
  popover: { slots: [slot("trigger", "Триггер"), slot("content", "Содержимое")] },
  questionnaire: { slots: [slot("question", "Вопрос")], groups: [group("options", "Варианты", slot("control", "Выбор"), slot("label", "Метка"))] },
  "radio-group": { slots: [slot("label", "Заголовок")], groups: [group("options", "Варианты", slot("control", "Вариант"), slot("label", "Метка"))] },
  resizable: { groups: [group("panels", "Панели", slot("content", "Содержимое"))] },
  "scroll-area": { slots: [slot("content", "Содержимое")] },
  select: { slots: [slot("trigger", "Триггер")], groups: [group("options", "Варианты", slot("content", "Вариант"))] },
  sheet: { slots: [slot("trigger", "Триггер"), slot("header", "Заголовок"), slot("content", "Содержимое"), slot("footer", "Действия")] },
  sidebar: { slots: [slot("header", "Заголовок"), slot("content", "Содержимое"), slot("footer", "Подвал")] },
  table: { slots: [slot("caption", "Подпись")], groups: [group("headers", "Заголовки", slot("cells", "Ячейки")), group("rows", "Строки", slot("cells", "Ячейки")), group("footers", "Итоги", slot("cells", "Ячейки"))] },
  tabs: { groups: [group("tabs", "Вкладки", slot("trigger", "Вкладка"), slot("content", "Содержимое"))] },
  "toggle-group": { groups: [group("items", "Варианты", slot("content", "Вариант"))] },
  toast: { slots: [slot("title", "Заголовок"), slot("description", "Описание"), slot("action", "Действие")] },
  tooltip: { slots: [slot("trigger", "Триггер"), slot("content", "Подсказка")] },
  trace: { slots: [slot("header", "Заголовок")], groups: [group("steps", "Шаги", slot("content", "Шаг"))] },
};

const composedContentProperties: Readonly<Record<string, readonly string[]>> = {
  accordion: ["itemCount"],
  "alert-dialog": ["title", "description", "actionLabel", "cancelLabel"],
  alert: ["title", "description"],
  breadcrumb: ["itemCount", "currentLabel"],
  "button-group": ["itemCount"],
  card: ["title", "description", "showFooter"],
  carousel: ["itemCount"],
  collapsible: ["title", "content"],
  combobox: ["label"],
  command: ["itemCount"],
  "context-menu": ["triggerLabel", "itemCount"],
  "data-table": ["rowCount", "columnCount"],
  "date-picker": ["label"],
  dialog: ["title", "description"],
  drawer: ["title", "description"],
  "dropdown-menu": ["triggerLabel", "itemCount"],
  empty: ["title", "description", "actionLabel"],
  field: ["label", "description", "errorText"],
  "hover-card": ["triggerLabel", "title", "description"],
  "input-group": ["placeholder", "prefix", "suffix"],
  "input-otp": ["length", "value"],
  item: ["title", "description"],
  menubar: ["itemCount"],
  "message-scroller": ["messageCount"],
  "navigation-menu": ["itemCount"],
  pagination: ["itemCount"],
  popover: ["triggerLabel", "title"],
  questionnaire: ["question", "optionCount"],
  "radio-group": ["label", "optionCount"],
  resizable: ["panelCount"],
  "scroll-area": ["contentLines"],
  select: ["label"],
  sheet: ["title", "description"],
  sidebar: ["title", "itemCount"],
  table: ["caption", "rowCount", "columnCount"],
  tabs: ["tabCount"],
  "toggle-group": ["itemCount"],
  tooltip: ["triggerLabel", "content"],
  trace: ["title", "stepCount"],
};

const compositionDefaults: Readonly<Record<string, { slot?: string; groupType?: string }>> = {
  accordion: { slot: "content", groupType: "items" },
  alert: { slot: "description" },
  "alert-dialog": { slot: "description" },
  breadcrumb: { slot: "content", groupType: "items" },
  carousel: { slot: "content", groupType: "slides" },
  command: { slot: "content", groupType: "items" },
  "context-menu": { slot: "content", groupType: "items" },
  "data-table": { slot: "table" },
  "date-picker": { slot: "calendar" },
  dialog: { slot: "content" },
  drawer: { slot: "content" },
  "dropdown-menu": { slot: "content", groupType: "items" },
  field: { slot: "control" },
  "hover-card": { slot: "content" },
  "input-group": { slot: "control" },
  "input-otp": { slot: "content", groupType: "slots" },
  combobox: { slot: "content", groupType: "options" },
  menubar: { slot: "items", groupType: "menus" },
  "message-scroller": { slot: "content", groupType: "messages" },
  "navigation-menu": { slot: "content", groupType: "items" },
  pagination: { slot: "content", groupType: "pages" },
  "radio-group": { slot: "label", groupType: "options" },
  questionnaire: { slot: "label", groupType: "options" },
  popover: { slot: "content" },
  resizable: { slot: "content", groupType: "panels" },
  select: { slot: "content", groupType: "options" },
  table: { slot: "cells", groupType: "rows" },
  tabs: { slot: "content", groupType: "tabs" },
  toast: { slot: "description" },
  "toggle-group": { slot: "content", groupType: "items" },
  tooltip: { slot: "content" },
  trace: { slot: "content", groupType: "steps" },
};

const fitWidthComponents = new Set([
  "avatar",
  "badge",
  "button",
  "kbd",
  "spinner",
  "toggle",
]);

export const componentCatalog: readonly ComponentDefinition[] = catalogDefinitions.map((definition) => {
  const componentComposition = composition[definition.id];
  const slots = componentComposition?.slots ?? [];
  const groups = componentComposition?.groups ?? [];
  const defaults = compositionDefaults[definition.id];
  const defaultSlot = defaults?.slot
    ?? slots.find((candidate) => candidate.id === "content")?.id
    ?? slots.find((candidate) => candidate.id === "children")?.id
    ?? slots[0]?.id
    ?? groups[0]?.slots[0]?.id
    ?? "";
  const defaultGroupType = defaults?.groupType ?? (slots.length === 0 && groups.length > 0 ? groups[0]?.id ?? "" : "");
  const excludedProperties = new Set(composedContentProperties[definition.id] ?? []);
  return {
    ...definition,
    properties: definition.properties.filter((property) => !excludedProperties.has(property.key)),
    slots,
    groups,
    acceptsChildren: slots.length > 0 || groups.length > 0,
    defaultSlot,
    defaultGroupType,
    defaultWidth: fitWidthComponents.has(definition.id) ? "fit" : "fill",
  };
});

export function getComponentDefinition(id: string): ComponentDefinition | undefined {
  return componentCatalog.find((component) => component.id === id);
}

export function getComponentsByCategory(category: ComponentCategoryID): readonly ComponentDefinition[] {
  return componentCatalog.filter((component) => component.category === category);
}

export function createDefaultProps(component: ComponentDefinition): Record<string, ComponentPropertyValue> {
  return Object.fromEntries(component.properties.map((property) => [property.key, property.defaultValue]));
}
