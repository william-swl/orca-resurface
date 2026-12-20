import { execFile } from 'node:child_process'
import { access, readdir, stat } from 'node:fs/promises'
import { extname, join, relative } from 'node:path'
import { promisify } from 'node:util'
import type { ArtifactItem, EnvKind, GitSnapshot } from './types'

const execFileAsync = promisify(execFile)

const IGNORED_DIRS = new Set([
  '.git',
  'node_modules',
  '.next',
  'dist',
  'build',
  '.cache',
  '__pycache__',
  '.venv',
  'venv',
  '.orca'
])

const FILE_KIND_MAP: Record<string, string> = {
  '.pptx': 'PPT',
  '.ppt': 'PPT',
  '.key': 'PPT',
  '.pdf': 'PDF 报告',
  '.docx': '文档',
  '.doc': '文档',
  '.md': 'Markdown',
  '.txt': '文本',
  '.xlsx': '表格',
  '.xls': '表格',
  '.csv': '数据表',
  '.png': '图片',
  '.jpg': '图片',
  '.jpeg': '图片',
  '.webp': '图片',
  '.svg': '矢量图',
  '.gif': '动图',
  '.html': '网页',
  '.py': 'Python 脚本',
  '.ts': 'TypeScript',
  '.tsx': 'TSX',
  '.js': 'JavaScript',
  '.json': 'JSON',
  '.sql': 'SQL'
}

export async function detectEnvKind(dirPath: string | null): Promise<EnvKind> {
  if (!dirPath) return 'folder'
  try {
    await access(join(dirPath, '.git'))
    return 'git'
  } catch {
    return 'folder'
  }
}

async function runGit(dirPath: string, args: string[]): Promise<string | null> {
  try {
    const { stdout } = await execFileAsync('git', args, {
      cwd: dirPath,
      timeout: 3000,
      maxBuffer: 256 * 1024
    })
    return stdout.trim()
  } catch {
    return null
  }
}

export async function collectGitSnapshot(dirPath: string | null): Promise<GitSnapshot | null> {
  if (!dirPath) return null
  const branch = await runGit(dirPath, ['rev-parse', '--abbrev-ref', 'HEAD'])
  if (!branch) return null

  const [statusRaw, aheadBehindRaw, lastCommitRaw] = await Promise.all([
    runGit(dirPath, ['status', '--porcelain']),
    runGit(dirPath, ['rev-list', '--left-right', '--count', 'HEAD...@{u}']),
    runGit(dirPath, ['log', '-1', '--oneline'])
  ])

  const dirtyLines = statusRaw ? statusRaw.split('\n').filter(Boolean) : []
  const dirtyFiles = dirtyLines.slice(0, 8).map((line) => line.slice(3).trim())

  let ahead = 0
  let behind = 0
  let hasUpstream = false
  if (aheadBehindRaw) {
    const parts = aheadBehindRaw.split(/\s+/)
    if (parts.length >= 2) {
      ahead = Number.parseInt(parts[0], 10) || 0
      behind = Number.parseInt(parts[1], 10) || 0
      hasUpstream = true
    }
  }

  return {
    branch,
    dirtyCount: dirtyLines.length,
    dirtyFiles,
    ahead,
    behind,
    hasUpstream,
    lastCommit: lastCommitRaw || '（尚无提交记录）',
    capturedAt: Date.now()
  }
}

function classifyFileKind(fileName: string): string {
  const ext = extname(fileName).toLowerCase()
  return FILE_KIND_MAP[ext] || '文件'
}

export async function collectRecentFiles(
  dirPath: string | null,
  limit = 6
): Promise<ArtifactItem[]> {
  if (!dirPath) return []
  const collected: Array<{ path: string; name: string; kind: string; modifiedAt: number }> = []

  async function walk(currentDir: string, depth: number): Promise<void> {
    if (depth > 2) return
    let entries
    try {
      entries = await readdir(currentDir, { withFileTypes: true })
    } catch {
      return
    }
    for (const entry of entries) {
      if (entry.name.startsWith('.')) continue
      const fullPath = join(currentDir, entry.name)
      if (entry.isDirectory()) {
        if (!IGNORED_DIRS.has(entry.name)) {
          await walk(fullPath, depth + 1)
        }
        continue
      }
      if (!entry.isFile()) continue
      try {
        const info = await stat(fullPath)
        collected.push({
          path: relative(dirPath!, fullPath),
          name: entry.name,
          kind: classifyFileKind(entry.name),
          modifiedAt: info.mtimeMs
        })
      } catch {
        // Ignore transient or unreadable files.
      }
    }
  }

  await walk(dirPath, 0)
  collected.sort((a, b) => b.modifiedAt - a.modifiedAt)

  return collected.slice(0, limit).map((item) => ({
    path: item.path,
    name: item.name,
    role: 'output',
    kind: item.kind,
    modifiedAt: item.modifiedAt
  }))
}

// Strip ANSI terminal escape sequences so LLM prompts stay clean and token-efficient.
export function stripAnsi(text: string): string {
  // eslint-disable-next-line no-control-regex
  return text.replace(/\u001b\[[0-9;?]*[ -/]*[@-~]/g, '').replace(/\u001b\][^\u0007]*\u0007/g, '')
}
