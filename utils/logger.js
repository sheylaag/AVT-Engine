const colors = {
  reset: '\x1b[0m',
  cyan: '\x1b[36m',
  yellow: '\x1b[33m',
  red: '\x1b[31m',
  green: '\x1b[32m',
  magenta: '\x1b[35m'
}

function colorize (text, color) {
  return `${color}${text}${colors.reset}`
}

const logger = {
  info: (msg, meta) => {
    console.log(`${colorize('INFO', colors.green)} ${msg}`, meta || '')
  },
  warn: (msg, meta) => {
    console.warn(`${colorize('WARN', colors.yellow)} ${msg}`, meta || '')
  },
  error: (msg, meta) => {
    console.error(`${colorize('ERROR', colors.red)} ${msg}`, meta || '')
  },
  async timed (name, fn) {
    const start = Date.now()
    try {
      const result = await fn()
      const duration = Date.now() - start
      console.log(`${colorize('DONE', colors.cyan)} ${name} in ${duration} ms`)
      return result
    } catch (err) {
      const duration = Date.now() - start
      console.error(`${colorize('FAIL', colors.red)} ${name} after ${duration} ms`, err.message)
      throw err
    }
  }
}

export default logger
