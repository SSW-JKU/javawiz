import { defineStore } from 'pinia'
import { reactive, toRefs, watch } from 'vue'
// A type-only import: the store must not load the Array View's modules, so its tests can import it directly.
import type { IndexLabelSetting } from '@/components/DataStructureVisualizations/TheArrayVisualization/types'

/**
 * A kind of hovered element that highlights the objects it points to, or that its highlighted variables point to:
 * variables, fields, and array elements; objects (through their fields or elements); method calls (through `this` and
 * their locals); and classes (through their statics).
 */
export type ReferenceHighlightSource = 'variables' | 'objects' | 'methods' | 'classes'

/**
 * Which objects are highlighted besides the hovered element: only those it points to directly, or also every
 * object reachable from them through fields, array elements, and String backing arrays.
 */
export type ReferencedObjectScope = 'direct' | 'transitive'

/**
 * What is highlighted of an object that a hovered variable, field, or array element points to:
 * only its header, or also its fields, array elements, or String content.
 */
export type ReferencedObjectExtent = 'header' | 'fullObject'

/**
 * How hovering highlights related elements. One value applies to every view, because all views
 * highlight by the same rule. Each hover setting adds its field here and its default to `DEFAULT_SETTINGS`.
 */
export type HoverSettings = {
  /** The kinds of hovered elements that highlight referenced objects; the others highlight none. */
  referenceHighlightSources: ReferenceHighlightSource[]
  referencedObjectScope: ReferencedObjectScope
  referencedObjectExtent: ReferencedObjectExtent
}

/** Settings of the Flowchart View's settings panel. */
export type FlowchartSettings = {
  autoInline: boolean
  /** Whether long statements are cut to `widthLimit` pixels. */
  useWidthLimit: boolean
  widthLimit: number
  followActive: boolean
  showValues: boolean
  /** Whether an if statement draws its true branch on the left. */
  trueCaseLeft: boolean
}

/** Settings of the Memory View's settings panel. */
export type MemorySettings = {
  showDataStructureDetails: boolean
  showDataStructureStatics: boolean
  showDataStructureFields: boolean
  showMemory: boolean
}

/** Settings above the Event History View. Its method filters and search depend on the program and are not saved. */
export type HistorySettings = {
  showFieldAssignments: boolean
  showArrayInitialization: boolean
  /** Lists the default values that the fields of a new object get when its constructor starts (JW-917). */
  showObjectInitialization: boolean
}

/** Settings of the Array View's settings panel. */
export type ArraySettings = {
  showArgs: boolean
  onlyCurrentStackFrame: boolean
  highlightIndexes: boolean
  /** The index expressions the user added; the view adds the detected ones in every step. */
  indexLabels: IndexLabelSetting[]
}

/**
 * Field names the List View looks for, and the classes the user ticked. The class lists hold only the user's own
 * choice, never detected classes: after each compilation the view selects the ticked classes the program has, and
 * detects classes when it has none of them. Empty means the user has ticked nothing.
 */
export type ListSettings = {
  nextName: string, valName: string, prevName: string, listClassNames: string[], nodeClassNames: string[]
}

/** Field names the Tree View looks for, and the classes the user ticked; the class lists work as in `ListSettings`. */
export type TreeSettings = {
  leftName: string, rightName: string, valueName: string, parentName: string, treeClassNames: string[], nodeClassNames: string[]
}

/**
 * Settings saved in the browser's local storage: the JavaWiz-wide ones from the Settings overlay and one group per
 * view for its settings panel. Each setting adds its field here and its default to `DEFAULT_SETTINGS`.
 */
export type Settings = {
  hover: HoverSettings
  flowchart: FlowchartSettings
  memory: MemorySettings
  history: HistorySettings
  array: ArraySettings
  list: ListSettings
  tree: TreeSettings
}

export const DEFAULT_SETTINGS: Settings = {
  hover: {
    referenceHighlightSources: ['variables'],
    referencedObjectScope: 'direct',
    referencedObjectExtent: 'header'
  },
  flowchart: {
    autoInline: true,
    useWidthLimit: false,
    widthLimit: 150,
    followActive: true,
    showValues: true,
    trueCaseLeft: true
  },
  memory: {
    showDataStructureDetails: false,
    showDataStructureStatics: false,
    showDataStructureFields: true,
    showMemory: false
  },
  history: {
    showFieldAssignments: true,
    showArrayInitialization: false,
    showObjectInitialization: false
  },
  array: {
    showArgs: true,
    onlyCurrentStackFrame: false,
    highlightIndexes: false,
    indexLabels: []
  },
  list: { nextName: 'next', valName: 'val', prevName: 'prev', listClassNames: [], nodeClassNames: [] },
  tree: { leftName: 'left', rightName: 'right', valueName: 'val', parentName: 'parent', treeClassNames: [], nodeClassNames: [] }
}

/** The local-storage key under which all JavaWiz-wide settings are saved as one JSON object. */
export const SETTINGS_STORAGE_KEY = 'JAVAWIZ_settings'

/**
 * Returns `defaults` with each field replaced by the saved value of the same kind, so settings saved by an
 * older or newer JavaWiz version never break the current one. Two values have the same kind when both are
 * arrays, both are plain objects (then merged the same way, field by field), or both have the same `typeof`.
 * Fields that `defaults` does not have are dropped. Array elements are not checked.
 *
 *   mergeSavedSettings({ on: true, n: 1 }, { on: false, n: 'x', old: 3 })  // { on: false, n: 1 }
 */
export function mergeSavedSettings<T extends Record<string, unknown>> (defaults: T, saved: unknown): T {
  if (!isPlainObject(saved)) return defaults
  const merged: Record<string, unknown> = {}
  for (const [key, defaultValue] of Object.entries(defaults)) {
    const savedValue = saved[key]
    if (isPlainObject(defaultValue)) {
      merged[key] = mergeSavedSettings(defaultValue, savedValue)
    } else if (Array.isArray(defaultValue)) {
      merged[key] = Array.isArray(savedValue) ? savedValue : defaultValue
    } else {
      merged[key] = typeof savedValue === typeof defaultValue ? savedValue : defaultValue
    }
  }
  return merged as T
}

function isPlainObject (value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/**
 * Reads the saved settings, or the defaults when nothing valid is saved. Local storage can be missing
 * (server-side rendering in tests) or throw (blocked by privacy settings in some browsers and IDE webviews);
 * JavaWiz then simply starts with the defaults.
 */
function loadSettings (): Settings {
  // A deep copy, because the store changes its settings in place and must never change the shared defaults.
  const defaults = structuredClone(DEFAULT_SETTINGS)
  try {
    // Inside `try`, because reading `localStorage` itself throws when the browser blocks site data.
    const storage = globalThis.localStorage
    if (!storage) return defaults
    const savedText = storage.getItem(SETTINGS_STORAGE_KEY)
    const saved = parseJson(savedText)
    const savedGroups = isPlainObject(saved) ? saved : {}
    // A group saved in the settings object wins over the separate keys used before.
    return mergeSavedSettings(defaults, { ...readSettingsFromSeparateKeys(storage), ...savedGroups })
  } catch {
    return defaults
  }
}

/**
 * Reads the view settings that older JavaWiz versions saved under separate local-storage keys, so users keep
 * them. Only keys that hold a value are returned; `mergeSavedSettings` fills in the defaults and drops values
 * of the wrong kind. The old keys are no longer written, so they keep the values they had at the update.
 *
 *   ARRAY_show-args = 'false', LIST_nextName = 'succ'   →   { array: { showArgs: false }, list: { nextName: 'succ' } }
 */
function readSettingsFromSeparateKeys (storage: Storage): Partial<Record<keyof Settings, Record<string, unknown>>> {
  // An empty string counted as "nothing saved" in the views that wrote these keys.
  const text = (key: string) => storage.getItem(key) || undefined
  const flag = (key: string) => { const value = text(key); return value === undefined ? undefined : value === 'true' }
  return {
    flowchart: { trueCaseLeft: parseJson(text('trueCaseLeft')) },
    array: {
      showArgs: flag('ARRAY_show-args'),
      onlyCurrentStackFrame: flag('ARRAY_only-current-stack'),
      highlightIndexes: flag('ARRAY_highlight-indexes'),
      indexLabels: readIndexLabels(parseJson(text('ARRAY_indexes')))
    },
    list: { nextName: text('LIST_nextName'), valName: text('LIST_valName'), prevName: text('LIST_prevName') },
    tree: {
      leftName: text('TREE_leftName'),
      rightName: text('TREE_rightName'),
      valueName: text('TREE_valueName'),
      parentName: text('TREE_parentName')
    }
  }
}

/**
 * Index label settings saved by older versions named their expression `displayString`; it becomes `expression`.
 * Entries that are not objects are skipped, so one unreadable entry does not reset all other settings.
 */
function readIndexLabels (saved: unknown): IndexLabelSetting[] | undefined {
  if (!Array.isArray(saved)) return undefined
  // Only the kind of each entry is checked, not its fields, as for the other saved values, so the objects are
  // taken as index label settings through `unknown`.
  return (saved.filter(isPlainObject) as unknown as (IndexLabelSetting & { displayString?: string })[])
    .map(({ displayString, ...setting }) => ({ ...setting, expression: setting.expression ?? displayString ?? '' }))
}

/** The parsed JSON text, or `undefined` when there is no text or it is not valid JSON. */
function parseJson (text: string | null | undefined): unknown {
  if (!text) return undefined
  try {
    return JSON.parse(text)
  } catch {
    return undefined
  }
}

/** Saves the settings; does nothing when local storage is missing or refuses the write. */
function saveSettings (settings: Settings): void {
  try {
    globalThis.localStorage?.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(settings))
  } catch {
    // Not saving only means the settings return to their defaults after the next restart.
  }
}

/**
 * The saved settings. They are loaded once when the store is first used and saved whenever one of them changes.
 * Views bind their controls directly to a group's fields.
 *
 *   const settings = useSettingsStore()
 *   settings.hover.referencedObjectExtent = 'fullObject'   // saved right away
 *   <input v-model="settings.flowchart.showValues" type="checkbox">
 */
export const useSettingsStore = defineStore('settings', () => {
  // One reactive object, so a single deep watch saves every group. `toRefs` turns its groups into refs, which Pinia
  // needs to recognize them as store state. A view can take one field as a two-way ref with
  // `toRef(useSettingsStore().memory, 'showMemory')` and keep using it like its own `ref`.
  const settings = reactive(loadSettings())
  watch(settings, () => saveSettings(settings), { deep: true })
  return toRefs(settings)
})
