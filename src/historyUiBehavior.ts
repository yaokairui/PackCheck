export type HistoryImageInput = { id: string; originalFilename?: string; inputRole?: 'reference' | 'package'; imageUrl?: string; thumbnailUrl?: string; imageAvailable?: boolean }
export type HistoryDetailUiState = { editing: boolean; name: string; saving: boolean; selected: number }

export function historyThumbnailState(item: { thumbnailUrl?: string }, failed: boolean): 'available' | 'unavailable' { return item.thumbnailUrl && !failed ? 'available' : 'unavailable' }
export function groupHistoryImages(items: HistoryImageInput[]) { return (['reference', 'package'] as const).map(role => ({ role, files: items.filter(item => item.inputRole === role && (item.imageUrl || item.thumbnailUrl)) })).filter(group => group.files.length) }
export function resetHistoryDetailUi(name = ''): HistoryDetailUiState { return { editing: false, name, saving: false, selected: 0 } }
export async function saveHistoryProductName<T>(save: (name: string | null) => Promise<T>, value: string): Promise<T> { return save(value.trim() || null) }
