import { HeapById, HeapItem, LoadedClass, ProcessedHeap, ProcessedHeapItem } from '@/dto/TraceState'

/** Turns the backend's heap list into a map from heap item id to the item, linked to its loaded class. */
export function processHeap (
  heapItems: HeapItem[],
  loadedClasses: LoadedClass[]
): ProcessedHeap {
  const loadedClassesByName = new Map(loadedClasses.map(loadedClass => [loadedClass.class, loadedClass]))
  return new Map(heapItems.map((heapItem): [number, ProcessedHeapItem] => [heapItem.id, {
    ...heapItem,
    loadedClass: loadedClassesByName.get(heapItem.type)
  }]))
}

/** Turns a backend heap list into a map from heap item id to the item, for lookups without scanning the list. */
export function heapById (heapItems: readonly HeapItem[]): HeapById {
  return new Map(heapItems.map(heapItem => [heapItem.id, heapItem]))
}
