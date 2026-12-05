const win = navigator.platform.startsWith('Win')
const sep = win ? '\\' : '/'

function isAbsolute(p: string): boolean {
    if (win) return /^[A-Za-z]:[\\/]/.test(p) || p.startsWith('\\\\')
    return p.startsWith('/')
}

// Enough of Node's path.normalize for launcher install paths.
export function normalize(p: string): string {
    const replaced = win ? p.replace(/\//g, '\\') : p.replace(/\\/g, '/')
    const unc = win && replaced.startsWith('\\\\')
    const drive = win ? replaced.match(/^[A-Za-z]:/)?.[0] : undefined
    const absolute = unc || !!drive || replaced.startsWith(sep)

    let body = replaced
    if (drive) body = body.slice(drive.length)
    if (unc) body = body.replace(/^\\+/, '')
    else if (body.startsWith(sep)) body = body.slice(sep.length)

    const stack: string[] = []
    for (const part of body.split(sep)) {
        if (!part || part === '.') continue
        if (part === '..') {
            if (stack.length && stack[stack.length - 1] !== '..') stack.pop()
            else if (!absolute) stack.push('..')
            continue
        }
        stack.push(part)
    }

    const tail = stack.join(sep)
    if (unc) return `${sep}${sep}${tail}`
    if (drive) return tail ? `${drive}${sep}${tail}` : `${drive}${sep}`
    if (absolute) return `${sep}${tail}`
    return tail || '.'
}

export function join(...parts: string[]): string {
    const filtered = parts.filter((part) => part !== '')
    if (filtered.length === 0) return '.'

    let result = ''
    for (const part of filtered) {
        if (!result || isAbsolute(part)) {
            result = part
            continue
        }
        const needsSep = !result.endsWith('/') && !result.endsWith('\\')
        result = needsSep ? `${result}${sep}${part}` : `${result}${part}`
    }
    return normalize(result)
}

const path = { join, normalize }
export default path
