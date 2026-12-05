export type VdfValue = string | { [key: string]: VdfValue }

// Minimal parser for Valve's KeyValues (VDF/ACF) text format.
export function parseVdf(text: string): { [key: string]: VdfValue } {
    const tokens: string[] = []
    const re = /"((?:[^"\\]|\\.)*)"|([{}])/g
    let m: RegExpExecArray | null
    while ((m = re.exec(text))) {
        tokens.push(m[2] ?? m[1].replace(/\\(.)/g, '$1'))
    }

    let i = 0
    function parseObject(): { [key: string]: VdfValue } {
        const obj: { [key: string]: VdfValue } = {}
        while (i < tokens.length && tokens[i] !== '}') {
            const key = tokens[i++]
            if (tokens[i] === '{') {
                i++
                obj[key] = parseObject()
                i++ // skip "}"
            } else {
                obj[key] = tokens[i++]
            }
        }
        return obj
    }
    return parseObject()
}
