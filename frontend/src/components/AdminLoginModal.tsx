import { useState, type FormEvent } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import {
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Eye,
  EyeOff,
  Github,
  KeyRound,
  Lock,
  LogOut,
  ShieldCheck,
  X,
} from 'lucide-react'
import {
  api,
  ApiError,
  GITHUB_REPO_CONFIG,
  setStoredToken,
  STORAGE_MODE,
} from '../api/client'

interface AdminLoginModalProps {
  open: boolean
  isAdmin: boolean
  onClose: () => void
  onAuthChange: (authenticated: boolean) => void
}

export function AdminLoginModal({
  open,
  isAdmin,
  onClose,
  onAuthChange,
}: AdminLoginModalProps) {
  const [credential, setCredential] = useState('')
  const [showSecret, setShowSecret] = useState(false)
  const [showGuide, setShowGuide] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  const isGithubMode = STORAGE_MODE === 'github'
  const repoLabel =
    GITHUB_REPO_CONFIG.owner && GITHUB_REPO_CONFIG.repo
      ? `${GITHUB_REPO_CONFIG.owner}/${GITHUB_REPO_CONFIG.repo}@${GITHUB_REPO_CONFIG.branch}`
      : '未检测到仓库'

  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    if (!credential.trim()) return
    setLoading(true)
    setError('')
    try {
      const res = await api.login(credential.trim())
      setStoredToken(res.token)
      setCredential('')
      onAuthChange(true)
      onClose()
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.message)
      } else {
        setError(
          isGithubMode
            ? '无法连接 GitHub API，请检查网络连接'
            : '无法连接后端服务，请确认后端已启动',
        )
      }
    } finally {
      setLoading(false)
    }
  }

  function handleLogout() {
    setStoredToken(null)
    onAuthChange(false)
    onClose()
  }

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={onClose}
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#040a14]/75 backdrop-blur-sm p-4"
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.94, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.94, y: 12 }}
            transition={{ type: 'spring', stiffness: 360, damping: 28 }}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-2xl glass-panel p-5 sm:p-6 relative max-h-[90vh] overflow-y-auto custom-scroll"
          >
            <button
              onClick={onClose}
              className="absolute top-4 right-4 p-1.5 rounded-lg text-sky-300/70 hover:text-sky-100 hover:bg-sky-400/10 transition-colors"
            >
              <X className="w-4 h-4" />
            </button>

            {isAdmin ? (
              <div className="space-y-4">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-cyan-400/15 border border-cyan-400/35 flex items-center justify-center shrink-0">
                    <ShieldCheck className="w-5 h-5 text-cyan-300" />
                  </div>
                  <div className="min-w-0">
                    <h3 className="text-base font-semibold text-sky-50">已解锁编辑模式</h3>
                    <p className="text-xs text-sky-200/75 truncate">
                      {isGithubMode
                        ? `直连仓库：${repoLabel}`
                        : '您可以点亮城市、撰写游记与管理照片'}
                    </p>
                  </div>
                </div>

                {isGithubMode && (
                  <div className="rounded-xl bg-[#071324]/45 border border-sky-200/15 p-3 text-[11px] text-sky-200/80 leading-relaxed">
                    Token 仅保存在当前设备浏览器本地。手机上传的照片会自动压缩成 WebP 并提交到你仓库的{' '}
                    <code className="text-cyan-300">travel-data/</code> 目录。
                  </div>
                )}

                <div className="pt-1 flex gap-2.5">
                  <button
                    onClick={onClose}
                    className="flex-1 py-2.5 rounded-xl text-sm bg-sky-400/18 hover:bg-sky-400/28 border border-sky-300/35 text-sky-50 transition-colors"
                  >
                    继续记录
                  </button>
                  <button
                    onClick={handleLogout}
                    className="flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl text-sm bg-rose-500/18 hover:bg-rose-500/28 border border-rose-400/35 text-rose-100 transition-colors"
                  >
                    <LogOut className="w-4 h-4" />
                    退出
                  </button>
                </div>
              </div>
            ) : (
              <form onSubmit={handleSubmit} className="space-y-4">
                <div className="flex items-center gap-3 pr-6">
                  <div className="w-10 h-10 rounded-xl bg-sky-400/15 border border-sky-400/35 flex items-center justify-center shrink-0">
                    {isGithubMode ? (
                      <Github className="w-5 h-5 text-sky-200" />
                    ) : (
                      <Lock className="w-5 h-5 text-sky-300" />
                    )}
                  </div>
                  <div className="min-w-0">
                    <h3 className="text-base font-semibold text-sky-50">
                      {isGithubMode ? '连接 GitHub 解锁编辑' : '解锁管理员编辑'}
                    </h3>
                    <p className="text-xs text-sky-200/75 truncate">
                      {isGithubMode
                        ? `目标仓库：${repoLabel}`
                        : '访客可自由浏览；输入密码开启记录编辑'}
                    </p>
                  </div>
                </div>

                <div>
                  <label className="block text-xs text-sky-100/90 mb-1.5">
                    {isGithubMode ? 'GitHub Personal Access Token' : '管理密码'}
                  </label>
                  <div className="relative">
                    <KeyRound className="w-4 h-4 text-sky-300/75 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type={showSecret ? 'text' : 'password'}
                      autoFocus
                      autoComplete="off"
                      value={credential}
                      onChange={(e) => setCredential(e.target.value)}
                      placeholder={
                        isGithubMode
                          ? '粘贴 github_pat_... 或 ghp_...'
                          : '输入后端配置的 ADMIN_PASSWORD'
                      }
                      className="w-full pl-9 pr-10 py-2.5 rounded-xl bg-[#071324]/60 border border-sky-300/25 focus:border-sky-300/70 focus:outline-none text-sm text-sky-50 placeholder:text-sky-300/40"
                    />
                    <button
                      type="button"
                      onClick={() => setShowSecret((s) => !s)}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-sky-300/65 hover:text-sky-100"
                      title={showSecret ? '隐藏' : '显示'}
                    >
                      {showSecret ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>

                  {isGithubMode ? (
                    <div className="mt-2.5 space-y-2">
                      <p className="text-[11px] text-sky-200/75 leading-relaxed">
                        只需在手机上输入一次，之后免登录随时传图。Token 仅存在你本机浏览器中。
                      </p>

                      <button
                        type="button"
                        onClick={() => setShowGuide((g) => !g)}
                        className="w-full flex items-center justify-between px-3 py-2 rounded-xl bg-[#071324]/45 border border-sky-300/20 text-xs text-sky-200 hover:border-sky-300/45 transition-colors"
                      >
                        <span>如何 30 秒生成专属 Token？</span>
                        {showGuide ? (
                          <ChevronUp className="w-4 h-4 text-sky-300" />
                        ) : (
                          <ChevronDown className="w-4 h-4 text-sky-300" />
                        )}
                      </button>

                      {showGuide && (
                        <ol className="rounded-xl bg-[#071324]/55 border border-sky-300/18 p-3 text-[11px] text-sky-100/85 space-y-1.5 list-decimal list-inside leading-relaxed">
                          <li>
                            打开{' '}
                            <a
                              href="https://github.com/settings/personal-access-tokens/new"
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-0.5 text-cyan-300 underline hover:text-cyan-200"
                            >
                              GitHub Fine-grained Token 页面
                              <ExternalLink className="w-3 h-3" />
                            </a>
                          </li>
                          <li>
                            <strong>Repository access</strong> 选择 <strong>Only select repositories</strong>，只勾本仓库
                          </li>
                          <li>
                            <strong>Permissions → Repository permissions → Contents</strong> 改为{' '}
                            <strong className="text-cyan-200">Read and write</strong>
                          </li>
                          <li>点击最下方 Generate token，复制粘贴到上方即可</li>
                        </ol>
                      )}
                    </div>
                  ) : (
                    <p className="mt-1.5 text-[11px] text-sky-200/65">
                      本地开发默认密码为 <code className="text-cyan-300">admin123</code>（上线请通过 .env 修改）
                    </p>
                  )}
                </div>

                {error && (
                  <div className="px-3 py-2 rounded-lg bg-rose-500/18 border border-rose-400/35 text-xs text-rose-100 leading-relaxed">
                    {error}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={loading || !credential.trim()}
                  className="w-full py-2.5 rounded-xl text-sm font-medium text-slate-950 bg-gradient-to-r from-sky-300 to-cyan-300 hover:brightness-110 disabled:opacity-45 transition-all shadow-glow-sky"
                >
                  {loading
                    ? '正在校验权限...'
                    : isGithubMode
                      ? '验证并绑定本机编辑权限'
                      : '验证并进入编辑模式'}
                </button>
              </form>
            )}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  )
}
