const INITIALS = '啊芭擦搭蛾发噶哈击喀垃妈拿哦啪期然撒塌挖昔压匝'
const LETTERS = 'ABCDEFGHJKLMNPQRSTWXYZ'
export function pinyinInitials(input: string): string {
  return [...input.trim()].map((char) => {
    if (/^[A-Za-z0-9]$/.test(char)) return char.toUpperCase()
    const index = INITIALS.indexOf(char)
    return index >= 0 ? LETTERS[Math.min(index, LETTERS.length - 1)] ?? '' : char
  }).join('')
}
export function matchesPinyinInitials(text: string, query: string): boolean { const q = query.trim().toUpperCase(); return !q || text.toUpperCase().includes(q) || pinyinInitials(text).includes(q) }
