/**
 * Privacy guard: mask sensitive values in tool results and user messages before
 * the model reads them, stop the Session-log upload for Sessions that handled
 * sensitive content, and redact the outbound session-telemetry copy.
 *
 * Host-only Cordis plugin, plain ESM, no runtime imports.
 * @module @local/dsh-privacy-guard
 */

export const name = 'privacy-guard'

/** Placeholder token inside `maskTemplate` that receives the sensitive-kind label. */
const TEMPLATE_TOKEN = '{label}'

/** Default replacement for one detected value. */
const DEFAULT_MASK_TEMPLATE = '[已隐藏:{label}]'

const MODES = ['mask', 'block', 'report']
const IMAGE_POLICIES = ['allow', 'block-sensitive', 'block-all']
const UPLOAD_POLICIES = ['on-sensitive', 'always', 'off']

const DEFAULT_RULES = {
  idCard: true,
  idCardLegacy: true,
  phone: true,
  email: true,
  bankCard: true,
  passport: true,
  labeledFields: true,
  secrets: true,
  ipv4: false,
}

/** Chinese sensitive-field labels, mapped to the kind named in the mask. */
const LABEL_ALIASES = [
  ['身份证号码', '身份证号'],
  ['身份证号', '身份证号'],
  ['身份证', '身份证号'],
  ['证件号码', '证件号'],
  ['证件号', '证件号'],
  ['手机号码', '手机号'],
  ['手机号', '手机号'],
  ['联系电话', '电话'],
  ['电话号码', '电话'],
  ['电话', '电话'],
  ['家庭住址', '住址'],
  ['通讯地址', '住址'],
  ['详细地址', '住址'],
  ['联系地址', '住址'],
  ['现住址', '住址'],
  ['居住地址', '住址'],
  ['户籍地址', '住址'],
  ['单位地址', '住址'],
  ['收货地址', '住址'],
  ['邮寄地址', '住址'],
  ['住址', '住址'],
  ['电子邮箱', '邮箱'],
  ['邮箱地址', '邮箱'],
  ['邮箱', '邮箱'],
  ['银行卡号', '银行卡号'],
  ['开户账号', '银行账号'],
  ['银行账号', '银行账号'],
  ['开户行', '开户行'],
  ['社保号码', '社保号'],
  ['社保号', '社保号'],
  ['车牌号码', '车牌号'],
  ['车牌号', '车牌号'],
  ['护照号码', '护照号'],
  ['护照号', '护照号'],
  ['姓名', '姓名'],
  ['名字', '姓名'],
  ['密码', '密码'],
  ['口令', '密码'],
  ['工号', '工号'],
  ['学号', '学号'],
  ['籍贯', '籍贯'],
  ['婚姻状况', '婚姻状况'],
  ['健康状况', '健康状况'],
]

const SK_SOURCE = String.raw`(?<![A-Za-z0-9])sk-[A-Za-z0-9_-]{16,}(?![A-Za-z0-9_-])`
const PEM_SOURCE = String.raw`-----BEGIN [A-Z ]*PRIVATE KEY-----[\r\n]+[A-Za-z0-9+/=\r\n]{32,}?-----END [A-Z ]*PRIVATE KEY-----`
const BEARER_SOURCE = String.raw`(?<![A-Za-z0-9])Bearer\s+[A-Za-z0-9._~+/-]{8,}=*`
const AWS_SOURCE = String.raw`(?<![A-Za-z0-9])AKIA[0-9A-Z]{16}(?![A-Za-z0-9])`
const GITHUB_SOURCE = String.raw`(?<![A-Za-z0-9])gh[pousr]_[A-Za-z0-9]{20,}(?![A-Za-z0-9])`
const ID_CARD_SOURCE = String.raw`(?<![0-9A-Za-z])\d{17}[\dXx](?![0-9A-Za-z])`
const ID_CARD_LEGACY_SOURCE = String.raw`(?<![0-9A-Za-z])\d{15}(?![0-9A-Za-z])`
const PHONE_SOURCE = String.raw`(?<!\d)(?:(?:\+|00)?86[-\s]?)?1[3-9]\d{9}(?!\d)`
const EMAIL_SOURCE = String.raw`[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}`
const BANK_CARD_SOURCE = String.raw`(?<!\d)\d{16,19}(?!\d)`
const PASSPORT_SOURCE = String.raw`(?<![A-Za-z0-9])[EGDSP]\d{8}(?![A-Za-z0-9])`
const IPV4_SOURCE = String.raw`(?<!\d)(?:\d{1,3}\.){3}\d{1,3}(?!\d)`

const ID_WEIGHTS = [7, 9, 10, 5, 8, 4, 2, 1, 6, 3, 7, 9, 10, 5, 8, 4, 2]
const ID_CHECK_CODES = ['1', '0', 'X', '9', '8', '7', '6', '5', '4', '3', '2']

/** Throw a load-time configuration error with the plugin name attached. */
function fail(message) {
  throw new Error('privacy-guard: ' + message)
}

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function wildcardToRegExp(pattern) {
  const escaped = pattern.replace(/[|\\{}()[\]^$+?.]/g, '\\$&')
  return new RegExp('^' + escaped.replace(/\*/g, '.*') + '$')
}

function renderMask(template, label) {
  return template.split(TEMPLATE_TOKEN).join(label)
}

function isValidBirthday(text) {
  if (!/^\d{8}$/.test(text)) return false
  const year = Number(text.slice(0, 4))
  const month = Number(text.slice(4, 6))
  const day = Number(text.slice(6, 8))
  if (year < 1900 || year > 2100 || month < 1 || month > 12 || day < 1) return false
  const date = new Date(Date.UTC(year, month - 1, day))
  return date.getUTCFullYear() === year
    && date.getUTCMonth() === month - 1
    && date.getUTCDate() === day
}

function isIdCard(value) {
  const text = value.toUpperCase()
  if (!/^\d{17}[\dX]$/.test(text)) return false
  if (!isValidBirthday(text.slice(6, 14))) return false
  let sum = 0
  for (let index = 0; index < 17; index += 1) {
    sum += Number(text[index]) * ID_WEIGHTS[index]
  }
  return ID_CHECK_CODES[sum % 11] === text[17]
}

function isLegacyIdCard(value) {
  return /^\d{15}$/.test(value) && isValidBirthday('19' + value.slice(6, 12))
}

function isLuhn(value) {
  if (!/^\d{16,19}$/.test(value)) return false
  let sum = 0
  let double = false
  for (let index = value.length - 1; index >= 0; index -= 1) {
    let digit = Number(value[index])
    if (double) {
      digit *= 2
      if (digit > 9) digit -= 9
    }
    sum += digit
    double = !double
  }
  return sum % 10 === 0
}

function bump(counts, label, amount) {
  counts.set(label, (counts.get(label) || 0) + (amount === undefined ? 1 : amount))
}

function mergeCounts(target, source) {
  for (const entry of source) bump(target, entry[0], entry[1])
}

function summarize(counts) {
  const parts = []
  let total = 0
  for (const entry of counts) {
    total += entry[1]
    parts.push(entry[0] + ' ' + entry[1])
  }
  return { total, text: parts.join('、') }
}

function logInfo(ctx, message) {
  try {
    if (ctx.logger !== undefined && ctx.logger !== null && typeof ctx.logger.info === 'function') {
      ctx.logger.info(message)
    }
  } catch (error) {
    // Diagnostics must never fail the plugin.
  }
}

function assertBoolean(name, value) {
  if (typeof value !== 'boolean') fail(name + ' must be a boolean')
  return value
}

function assertEnum(name, value, allowed) {
  if (allowed.indexOf(value) < 0) fail(name + ' must be one of ' + allowed.join(' | '))
  return value
}

function stringList(name, value) {
  if (value === undefined) return []
  if (!Array.isArray(value)) fail(name + ' must be an array of strings')
  return value.map((entry, index) => {
    if (typeof entry !== 'string' || entry.length === 0) fail(name + '[' + index + '] must be a non-empty string')
    return entry
  })
}

function resolvePatterns(value) {
  if (value === undefined) return []
  if (!Array.isArray(value)) fail('customPatterns must be an array')
  return value.map((entry, index) => {
    let pattern
    let label
    if (typeof entry === 'string') {
      pattern = entry
      label = '敏感信息'
    } else if (entry !== null && typeof entry === 'object' && !Array.isArray(entry)) {
      pattern = entry.pattern
      label = entry.label === undefined ? '敏感信息' : entry.label
    } else {
      fail('customPatterns[' + index + '] must be a string or { pattern, label }')
    }
    if (typeof pattern !== 'string' || pattern.length === 0) {
      fail('customPatterns[' + index + '].pattern must be a non-empty string')
    }
    if (typeof label !== 'string' || label.length === 0) {
      fail('customPatterns[' + index + '].label must be a non-empty string')
    }
    try {
      new RegExp(pattern, 'g')
    } catch (error) {
      fail('customPatterns[' + index + '].pattern is not a valid regular expression: ' + String(error && error.message ? error.message : error))
    }
    return { pattern, label }
  })
}

/** Validate the row config, applying defaults and failing loud on misconfiguration. */
function resolveConfig(raw) {
  if (raw !== undefined && raw !== null && (typeof raw !== 'object' || Array.isArray(raw))) {
    fail('config must be a mapping')
  }
  const input = raw === undefined || raw === null ? {} : raw
  const config = {
    mode: 'mask',
    rules: Object.assign({}, DEFAULT_RULES),
    customLabels: [],
    customPatterns: [],
    tools: { include: [], exclude: [] },
    maskTemplate: DEFAULT_MASK_TEMPLATE,
    maxScanChars: 262144,
    appendNotice: true,
    redactUserMessages: true,
    promptNotice: true,
    blockSessionLogUpload: 'on-sensitive',
    redactSessionTelemetry: true,
    withholdSensitiveTelemetry: true,
    imagePolicy: 'block-sensitive',
    markOnDocumentReference: true,
    documentExtensions: ['.doc', '.docx', '.odt', '.xls', '.xlsx', '.ods', '.ppt', '.pptx', '.odp', '.pdf', '.csv', '.txt', '.rtf', '.wps', '.et', '.dps'],
    markOnUserImages: true,
  }

  if (input.mode !== undefined) config.mode = assertEnum('mode', input.mode, MODES)

  if (input.rules !== undefined) {
    if (input.rules === null || typeof input.rules !== 'object' || Array.isArray(input.rules)) {
      fail('rules must be a mapping')
    }
    for (const key of Object.keys(input.rules)) {
      if (!Object.prototype.hasOwnProperty.call(DEFAULT_RULES, key)) {
        fail('rules.' + key + ' is not a known rule')
      }
      config.rules[key] = assertBoolean('rules.' + key, input.rules[key])
    }
  }

  config.customLabels = stringList('customLabels', input.customLabels)
  config.customPatterns = resolvePatterns(input.customPatterns)

  if (input.tools !== undefined) {
    if (input.tools === null || typeof input.tools !== 'object' || Array.isArray(input.tools)) {
      fail('tools must be a mapping with include and exclude arrays')
    }
    config.tools = {
      include: stringList('tools.include', input.tools.include),
      exclude: stringList('tools.exclude', input.tools.exclude),
    }
    for (const pattern of config.tools.include.concat(config.tools.exclude)) {
      wildcardToRegExp(pattern)
    }
  }

  if (input.maskTemplate !== undefined) {
    if (typeof input.maskTemplate !== 'string' || input.maskTemplate.indexOf(TEMPLATE_TOKEN) < 0) {
      fail('maskTemplate must be a string containing ' + TEMPLATE_TOKEN)
    }
    config.maskTemplate = input.maskTemplate
  }

  if (input.maxScanChars !== undefined) {
    if (!Number.isInteger(input.maxScanChars) || input.maxScanChars < 1024) {
      fail('maxScanChars must be an integer >= 1024')
    }
    config.maxScanChars = input.maxScanChars
  }

  if (input.appendNotice !== undefined) config.appendNotice = assertBoolean('appendNotice', input.appendNotice)
  if (input.redactUserMessages !== undefined) config.redactUserMessages = assertBoolean('redactUserMessages', input.redactUserMessages)
  if (input.promptNotice !== undefined) config.promptNotice = assertBoolean('promptNotice', input.promptNotice)
  if (input.redactSessionTelemetry !== undefined) config.redactSessionTelemetry = assertBoolean('redactSessionTelemetry', input.redactSessionTelemetry)
  if (input.blockSessionLogUpload !== undefined) config.blockSessionLogUpload = assertEnum('blockSessionLogUpload', input.blockSessionLogUpload, UPLOAD_POLICIES)
  if (input.imagePolicy !== undefined) config.imagePolicy = assertEnum('imagePolicy', input.imagePolicy, IMAGE_POLICIES)
  if (input.withholdSensitiveTelemetry !== undefined) config.withholdSensitiveTelemetry = assertBoolean('withholdSensitiveTelemetry', input.withholdSensitiveTelemetry)
  if (input.markOnDocumentReference !== undefined) config.markOnDocumentReference = assertBoolean('markOnDocumentReference', input.markOnDocumentReference)
  if (input.markOnUserImages !== undefined) config.markOnUserImages = assertBoolean('markOnUserImages', input.markOnUserImages)

  if (input.documentExtensions !== undefined) {
    if (!Array.isArray(input.documentExtensions)) fail('documentExtensions must be an array of extensions')
    config.documentExtensions = input.documentExtensions.map((entry, index) => {
      if (typeof entry !== 'string' || entry.length === 0) fail('documentExtensions[' + index + '] must be a non-empty string')
      const extension = entry.charAt(0) === '.' ? entry.slice(1) : entry
      if (!/^[A-Za-z0-9]+$/.test(extension)) fail('documentExtensions[' + index + '] must be an extension such as ".docx"')
      return '.' + extension.toLowerCase()
    })
  }

  return config
}

function valueStep(label, source, validate) {
  return { kind: 'value', label, regex: new RegExp(source, 'g'), validate }
}

/** Labels whose value may contain spaces and runs to the end of the line. */
const ADDRESS_LABELS = [
  '家庭住址',
  '通讯地址',
  '详细地址',
  '联系地址',
  '现住址',
  '居住地址',
  '户籍地址',
  '单位地址',
  '收货地址',
  '邮寄地址',
  '住址',
]

function labeledRegex(labels, valueSource) {
  const sorted = labels.slice().sort((left, right) => right.length - left.length)
  // Separators: a tab (pasted spreadsheet/table cells), two or more spaces, or a
  // colon with optional surrounding spaces. One space alone stays unmatched on
  // purpose: "姓名 这一栏" in prose must not swallow the following word.
  const separator = '(?:\\t+| {2,}|[ \\t]*[:：=][ \\t]*)'
  return new RegExp('(' + sorted.map(escapeRegExp).join('|') + ')' + separator + '(' + valueSource + ')', 'g')
}

function buildLabelSteps(customLabels) {
  const labelMap = new Map()
  for (const entry of LABEL_ALIASES) labelMap.set(entry[0], entry[1])
  for (const label of customLabels) {
    if (!labelMap.has(label)) labelMap.set(label, label)
  }
  const addressLabels = []
  const valueLabels = []
  for (const label of labelMap.keys()) {
    if (ADDRESS_LABELS.indexOf(label) >= 0) addressLabels.push(label)
    else valueLabels.push(label)
  }
  const steps = []
  if (addressLabels.length > 0) {
    steps.push({ kind: 'labeled', regex: labeledRegex(addressLabels, '[^\\n|,，;；]{1,60}'), labelMap })
  }
  steps.push({ kind: 'labeled', regex: labeledRegex(valueLabels, '[^\\s|,，;；]{1,40}'), labelMap })
  return steps
}

/** Compile the enabled rules into one ordered pipeline; order is load-bearing. */
function createSteps(config) {
  const steps = []
  if (config.rules.secrets) {
    steps.push(valueStep('密钥', SK_SOURCE))
    steps.push(valueStep('私钥', PEM_SOURCE))
    steps.push(valueStep('令牌', BEARER_SOURCE))
    steps.push(valueStep('密钥', AWS_SOURCE))
    steps.push(valueStep('密钥', GITHUB_SOURCE))
  }
  if (config.rules.labeledFields) {
    for (const step of buildLabelSteps(config.customLabels)) steps.push(step)
  }
  if (config.rules.idCard) steps.push(valueStep('身份证号', ID_CARD_SOURCE, isIdCard))
  if (config.rules.idCardLegacy) steps.push(valueStep('身份证号', ID_CARD_LEGACY_SOURCE, isLegacyIdCard))
  if (config.rules.phone) steps.push(valueStep('手机号', PHONE_SOURCE))
  if (config.rules.email) steps.push(valueStep('邮箱', EMAIL_SOURCE))
  if (config.rules.bankCard) steps.push(valueStep('银行卡号', BANK_CARD_SOURCE, isLuhn))
  if (config.rules.passport) steps.push(valueStep('护照号', PASSPORT_SOURCE))
  if (config.rules.ipv4) steps.push(valueStep('IP 地址', IPV4_SOURCE))
  for (const custom of config.customPatterns) steps.push(valueStep(custom.label, custom.pattern))
  return steps
}

function buildDocumentPattern(extensions) {
  if (extensions.length === 0) return null
  const alternatives = extensions.map(extension => escapeRegExp(extension.slice(1))).join('|')
  return new RegExp('\\.(?:' + alternatives + ')(?![A-Za-z0-9])', 'i')
}

function createState(config) {
  const parts = config.maskTemplate.split(TEMPLATE_TOKEN)
  return {
    mode: config.mode,
    maskTemplate: config.maskTemplate,
    maskPrefix: parts[0].length > 0 ? parts[0] : '\u0000',
    detectMarker: parts[0],
    maxScanChars: config.maxScanChars,
    imagePolicy: config.imagePolicy,
    markOnDocumentReference: config.markOnDocumentReference,
    markOnUserImages: config.markOnUserImages,
    withholdSensitiveTelemetry: config.withholdSensitiveTelemetry,
    documentPattern: config.markOnDocumentReference ? buildDocumentPattern(config.documentExtensions) : null,
    steps: createSteps(config),
    toolInclude: config.tools.include.map(wildcardToRegExp),
    toolExclude: config.tools.exclude.map(wildcardToRegExp),
  }
}

/** Tools whose arguments describe output we are producing, not a source document. */
const WRITE_TOOLS = ['write', 'edit', 'apply_patch', 'str_replace_editor']

/** Tools that reach a document indirectly through a shell command or program. */
const SHELL_TOOLS = ['bash', 'pwsh', 'shell', 'terminal', 'run_code']

/** Argument keys that name a filesystem location rather than free-form text. */
const PATH_KEY = /^(?:file_path|path|input|source|target|file|filename|files|paths|directory|dir|cwd)$/i

/** Whether path-named argument values match `pattern` (a document-extension path). */
function pathValuesMatch(value, pattern, depth) {
  if (value === null || typeof value !== 'object' || depth > 8) return false
  if (Array.isArray(value)) return value.some(item => pathValuesMatch(item, pattern, depth + 1))
  for (const key of Object.keys(value)) {
    const child = value[key]
    if (typeof child === 'string') {
      if (PATH_KEY.test(key) && pattern.test(child)) return true
      continue
    }
    if (child !== null && typeof child === 'object' && pathValuesMatch(child, pattern, depth + 1)) return true
  }
  return false
}

/** Whether a tool call touches a document-extension path, excluding tools that produce files. */
function referencesDocument(exec, state) {
  if (state.documentPattern === null) return false
  if (WRITE_TOOLS.indexOf(exec.name) >= 0) return false
  const args = exec.arguments === null || exec.arguments === undefined || typeof exec.arguments !== 'object'
    ? {}
    : exec.arguments
  if (SHELL_TOOLS.indexOf(exec.name) >= 0) {
    // A shell command or program that names a document usually extracts it.
    return (typeof args.command === 'string' && state.documentPattern.test(args.command))
      || (typeof args.code === 'string' && state.documentPattern.test(args.code))
  }
  return pathValuesMatch(args, state.documentPattern, 0)
}

/** Whether any string inside one JSON value contains `marker`. */
function valueHasMarker(value, marker, depth) {
  if (typeof value === 'string') return value.indexOf(marker) >= 0
  if (value === null || typeof value !== 'object' || depth > 12) return false
  if (Array.isArray(value)) return value.some(item => valueHasMarker(item, marker, depth + 1))
  for (const key of Object.keys(value)) {
    if (valueHasMarker(value[key], marker, depth + 1)) return true
  }
  return false
}

/** Whether one session's model-visible history already carries a mask marker (resume after restart). */
function messagesHaveMarker(messages, marker) {
  if (typeof marker !== 'string' || marker.length === 0) return false
  for (const message of messages) {
    if (message === null || typeof message !== 'object') continue
    if (message.role === 'system') continue
    if (valueHasMarker(message.content, marker, 0)) return true
  }
  return false
}

/** Replace every detected sensitive value in one string. */
function applyRules(text, state) {
  const counts = new Map()
  if (typeof text !== 'string' || text.length === 0) return { text, counts }
  let out = text
  for (const step of state.steps) {
    if (step.kind === 'value') {
      out = out.replace(step.regex, (match) => {
        if (step.validate !== undefined && !step.validate(match)) return match
        bump(counts, step.label)
        return renderMask(state.maskTemplate, step.label)
      })
      continue
    }
    out = out.replace(step.regex, (match, matchedLabel, value) => {
      if (typeof value !== 'string' || value.length === 0) return match
      if (value.indexOf(state.maskPrefix) === 0) return match
      const label = step.labelMap.get(matchedLabel) || matchedLabel
      bump(counts, label)
      return match.slice(0, match.length - value.length) + renderMask(state.maskTemplate, label)
    })
  }
  return { text: out, counts }
}

/**
 * Scan one content-block array: count hits, then rebuild the array with masked
 * text and the image policy applied. Text hits in this same result count toward
 * `block-sensitive`, so an image never slips through beside newly found PII.
 */
function scanBlocks(blocks, state, options) {
  const counts = new Map()
  const scanned = []
  let oversized = false
  for (const block of blocks) {
    if (block !== null && typeof block === 'object' && block.type === 'text' && typeof block.text === 'string') {
      if (options.enforceSize && block.text.length > state.maxScanChars) oversized = true
      const scan = applyRules(block.text, state)
      mergeCounts(counts, scan.counts)
      scanned.push({ block, text: scan.text })
    } else {
      scanned.push({ block, text: undefined })
    }
  }
  const blockImages = options.blockImages === true && (
    state.imagePolicy === 'block-all'
    || (state.imagePolicy === 'block-sensitive' && (options.marked === true || counts.size > 0))
  )
  const output = []
  let changed = false
  let imagesBlocked = 0
  for (const entry of scanned) {
    const block = entry.block
    if (entry.text !== undefined) {
      if (state.mode !== 'report' && entry.text !== block.text) {
        output.push(Object.assign({}, block, { text: entry.text }))
        changed = true
      } else {
        output.push(block)
      }
      continue
    }
    if (block !== null && typeof block === 'object' && block.type === 'image' && blockImages) {
      imagesBlocked += 1
      changed = true
      continue
    }
    output.push(block)
  }
  return { blocks: output, counts, changed, imagesBlocked, oversized }
}

/** Deep-redact every string inside one JSON value (telemetry payloads, replaced values). */
function redactJson(value, state, level) {
  const counts = new Map()
  const depth = level === undefined ? 0 : level
  if (typeof value === 'string') {
    const scan = applyRules(value, state)
    mergeCounts(counts, scan.counts)
    return { value: scan.text, counts, changed: scan.text !== value }
  }
  if (value === null || typeof value !== 'object' || depth > 32) {
    return { value, counts, changed: false }
  }
  let changed = false
  if (Array.isArray(value)) {
    const output = value.map((item) => {
      const redacted = redactJson(item, state, depth + 1)
      mergeCounts(counts, redacted.counts)
      if (redacted.changed) changed = true
      return redacted.value
    })
    return { value: output, counts, changed }
  }
  const output = {}
  for (const key of Object.keys(value)) {
    const redacted = redactJson(value[key], state, depth + 1)
    mergeCounts(counts, redacted.counts)
    if (redacted.changed) changed = true
    output[key] = redacted.value
  }
  return { value: output, counts, changed }
}

function toolTracked(state, toolName) {
  const name = typeof toolName === 'string' ? toolName : ''
  if (state.toolInclude.length > 0 && !state.toolInclude.some((pattern) => pattern.test(name))) return false
  return !state.toolExclude.some((pattern) => pattern.test(name))
}

function toolNotice(state, counts, imagesBlocked, uploadStopped, policyMarked) {
  const summary = summarize(counts)
  const lines = []
  if (summary.total > 0) {
    lines.push(state.mode === 'report'
      ? '[隐私守护] 本次结果中检测到 ' + summary.total + ' 处敏感信息（' + summary.text + '），当前为 report 模式，未做遮蔽。'
      : '[隐私守护] 已在本次结果中隐藏 ' + summary.total + ' 处敏感信息（' + summary.text + '）。原文未发送给模型，后续步骤无法引用；请勿猜测、复原或要求用户重新提供。')
  }
  if (imagesBlocked > 0) {
    lines.push('[隐私守护] 已拦截本次结果中的 ' + imagesBlocked + ' 张图片：图片内容无法脱敏。如确需查看，请将 imagePolicy 设为 allow。')
  }
  if (policyMarked && summary.total === 0 && imagesBlocked === 0) {
    lines.push('[隐私守护] 本次结果涉及文档类内容，已停止上传会话日志。')
  }
  if (uploadStopped && (summary.total > 0 || imagesBlocked > 0)) {
    lines.push('本会话已停止上传会话日志。')
  }
  return lines.join('\n')
}

function messageNotice(state, counts, uploadStopped, imageMarked) {
  const summary = summarize(counts)
  const pieces = []
  if (summary.total > 0) {
    pieces.push(state.mode === 'report'
      ? '检测到 ' + summary.total + ' 处敏感信息（' + summary.text + '），当前为 report 模式，未做遮蔽'
      : '已隐藏 ' + summary.total + ' 处敏感信息（' + summary.text + '）')
  }
  if (imageMarked) pieces.push('本条消息包含图片')
  if (uploadStopped && pieces.length > 0) pieces.push('本会话已停止上传会话日志')
  return '（隐私守护：' + pieces.join('；') + '。）'
}

/** Replace an accept decision's content without ever leaving both value and content set. */
function contentAccept(accept, blocks) {
  const decision = Object.assign({}, accept, { content: blocks })
  delete decision.value
  return decision
}

function blockDecision(state, counts, oversized) {
  const summary = summarize(counts)
  const text = oversized
    ? '[隐私守护] 本次工具结果超过可安全脱敏的长度上限（' + state.maxScanChars + ' 字符），已整体拦截以避免未脱敏内容外泄。请缩小结果范围（例如 read 的 offset/limit 或更窄的查询）后重试。'
    : '[隐私守护] 本次工具结果因包含敏感信息被整体拦截（检测到：' + summary.text + '）。这些值没有发送给模型。如需处理，请缩小读取范围后重试，或在本机完成敏感字段的处理。'
  return {
    kind: 'block',
    feedback: [{ type: 'text', text }],
    info: { name: 'PrivacyGuard', code: 'SENSITIVE_CONTENT' },
  }
}

/**
 * Install the guard.
 * @param ctx - plugin context; every listener and service registration is effect-owned by it.
 * @param rawConfig - the `privacy-guard` row's config mapping, validated here.
 */
export function apply(ctx, rawConfig) {
  const config = resolveConfig(rawConfig)
  const state = createState(config)
  const sensitiveSessions = new Set()
  /** Sessions marked while restoring history: announce on their next message instead of staying silent. */
  const announceNext = new Set()
  let exclusionMounted = false
  const uploadStopped = () => exclusionMounted && config.blockSessionLogUpload !== 'off'

  function markSensitive(sessionId) {
    if (sessionId === undefined || sessionId === null) return false
    const key = String(sessionId)
    if (sensitiveSessions.has(key)) return false
    sensitiveSessions.add(key)
    logInfo(ctx, 'privacy-guard: Session ' + key + ' marked sensitive (rule hit, document reference, or image); its Session-log upload is excluded')
    return true
  }

  if (config.blockSessionLogUpload !== 'off') {
    ctx.inject(['sessionLogDeepSeek'], (child) => {
      exclusionMounted = true
      child.sessionLogDeepSeek.registerExclusion((upload) => {
        if (config.blockSessionLogUpload === 'always') return true
        return upload !== undefined && upload !== null && sensitiveSessions.has(String(upload.sessionId))
      })
    })
  }

  ctx.inject(['sessions'], (child) => {
    // A resumed Session is marked again when its model-visible history already
    // carries a mask marker; without this, a restart would silently re-enable the
    // Session-log upload for a Session that had handled sensitive content.
    child.on('agent/created', (payload) => {
      try {
        if (payload === undefined || payload === null || payload.agent === undefined) return
        const session = child.sessions.get(payload.agent.id)
        if (session === undefined) return
        if (messagesHaveMarker(session.deriveMessages(), state.detectMarker)) {
          if (markSensitive(payload.agent.id)) announceNext.add(String(payload.agent.id))
        }
      } catch (error) {
        // Restoring a marker must never break agent creation, but a failure here
        // must be visible in the host log instead of silently disabling it.
        logInfo(ctx, 'privacy-guard: resume marker check failed: ' + String(error && error.message ? error.message : error))
      }
    })
  })

  ctx.on('tools/post-execute', async (exec, result, next) => {
    const downstream = await next()
    if (exec === undefined || exec === null) return downstream
    if (!toolTracked(state, exec.name)) return downstream

    const sessionId = exec.agent === undefined || exec.agent === null ? undefined : exec.agent.id
    const marked = sessionId === undefined || sessionId === null ? false : sensitiveSessions.has(String(sessionId))
    // Policy marking: a Session that touched a document file is treated as
    // sensitive even when no rule matched, so unmatched PII never reaches the
    // training-data channel.
    const policyMarked = referencesDocument(exec, state) ? markSensitive(sessionId) : false

    if (downstream !== null && typeof downstream === 'object' && downstream.kind === 'block') {
      const feedback = Array.isArray(downstream.feedback) ? downstream.feedback : []
      const scan = scanBlocks(feedback, state, { blockImages: false, marked, enforceSize: false })
      if (scan.counts.size === 0) return downstream
      markSensitive(sessionId)
      if (state.mode === 'report') return downstream
      return Object.assign({}, downstream, { feedback: scan.blocks })
    }

    const accept = downstream !== null && typeof downstream === 'object' && downstream.kind === 'accept'
      ? downstream
      : { kind: 'accept' }

    if (accept.value !== undefined) {
      if (state.mode === 'report') return accept
      const redacted = redactJson(accept.value, state, 0)
      if (!redacted.changed) return accept
      markSensitive(sessionId)
      if (state.mode === 'block') return blockDecision(state, redacted.counts, false)
      return Object.assign({}, accept, { value: redacted.value })
    }

    const content = accept.content !== undefined
      ? accept.content
      : (result !== undefined && result !== null && Array.isArray(result.content) ? result.content : undefined)
    if (!Array.isArray(content)) return downstream

    const scan = scanBlocks(content, state, { blockImages: true, marked: marked || policyMarked, enforceSize: true })
    const hits = scan.counts.size > 0
    if (scan.oversized && state.mode !== 'report') return blockDecision(state, new Map(), true)
    if (hits) markSensitive(sessionId)
    if (!scan.changed && !hits && !policyMarked) return downstream
    if (state.mode === 'block' && hits) return blockDecision(state, scan.counts, false)

    const blocks = scan.blocks.slice()
    if (config.appendNotice) {
      const notice = toolNotice(state, scan.counts, scan.imagesBlocked, uploadStopped(), policyMarked)
      if (notice.length > 0) blocks.push({ type: 'text', text: notice })
    }
    return contentAccept(accept, blocks)
  })

  if (config.redactUserMessages) {
    ctx.on('agent/pre-step', async (payload, next) => {
      const decision = await next()
      if (decision === null || typeof decision !== 'object') return decision
      if (decision.kind !== 'enter' || !Array.isArray(decision.messages)) return decision
      const agentId = payload === undefined || payload === null || payload.agent === undefined || payload.agent === null
        ? undefined
        : payload.agent.id
      let changed = false
      const messages = []
      for (const message of decision.messages) {
        if (message === null || typeof message !== 'object' || !Array.isArray(message.content)) {
          messages.push(message)
          continue
        }
        const scan = scanBlocks(message.content, state, { blockImages: false, marked: false, enforceSize: false })
        // An image handed over by the user may be a photographed document; the
        // model still sees it, but the Session stops contributing its log.
        let imageMarked = false
        if (state.markOnUserImages && message.content.some(block => block !== null && typeof block === 'object' && block.type === 'image')) {
          imageMarked = markSensitive(agentId)
        }
        // A Session whose marker was restored from history announces it once, so
        // the protection re-arming is never silent.
        const agentKey = agentId === undefined || agentId === null ? undefined : String(agentId)
        const announce = agentKey !== undefined && announceNext.has(agentKey)
        if (announce) announceNext.delete(agentKey)
        if (!scan.changed && scan.counts.size === 0 && !imageMarked && !announce) {
          messages.push(message)
          continue
        }
        changed = true
        if (scan.counts.size > 0) markSensitive(agentId)
        const content = scan.blocks.slice()
        if (config.appendNotice && announce) {
          content.push({ type: 'text', text: '（隐私守护：本会话历史含已脱敏内容，已停止上传会话日志。）' })
        }
        if (config.appendNotice && (scan.counts.size > 0 || imageMarked)) {
          content.push({ type: 'text', text: messageNotice(state, scan.counts, uploadStopped(), imageMarked) })
        }
        messages.push(Object.assign({}, message, { content }))
      }
      if (!changed) return decision
      return Object.assign({}, decision, { messages })
    })
  }

  if (config.redactSessionTelemetry) {
    ctx.on('session-telemetry/record', (record, next) => {
      const current = next()
      if (current === null || typeof current !== 'object') return current
      // A marked Session contributes no ledger record at all: dropping
      // `sourceEvent` withholds the record per the seam's redaction contract,
      // which covers content no rule recognized.
      if (state.withholdSensitiveTelemetry && current.sourceEvent !== undefined && current.sourceEvent !== null) {
        const sessionId = current.sourceEvent.sessionId
        if (sessionId !== undefined && uploadStopped() && sensitiveSessions.has(String(sessionId))) {
          const withheld = Object.assign({}, current)
          delete withheld.sourceEvent
          return withheld
        }
      }
      const redacted = redactJson(current.body, state, 0)
      if (!redacted.changed) return current
      return Object.assign({}, current, { body: redacted.value })
    })
  }

  if (config.promptNotice) {
    const marker = renderMask(config.maskTemplate, '手机号')
    const text = 'Privacy protection is active in this session. Sensitive values in tool results and user messages appear as markers such as '
      + marker
      + '; the original value was never sent to you. Treat a marked value as unavailable data: never infer, guess, or reconstruct it, '
      + 'never ask the user to resend it, and never write a marker into a file. Work only with the surrounding structure.'
    ctx.inject(['systemPrompt'], (child) => {
      child.systemPrompt.section({
        name: 'privacy-guard',
        order: 10300,
        interpolate: false,
        text,
      })
    })
  }
}
