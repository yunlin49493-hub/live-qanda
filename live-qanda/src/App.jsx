import React, { useEffect, useMemo, useState } from 'react';
import { initializeApp, getApps } from 'firebase/app';
import {
  getAuth,
  signInAnonymously,
  onAuthStateChanged,
} from 'firebase/auth';
import {
  getFirestore,
  collection,
  addDoc,
  doc,
  updateDoc,
  deleteDoc,
  setDoc,
  onSnapshot,
  query,
  where,
  serverTimestamp,
  increment,
} from 'firebase/firestore';
import {
  MessageSquarePlus,
  Presentation,
  Database,
  Flame,
  ThumbsUp,
  Pin,
  CheckCircle2,
  Maximize2,
  Minimize2,
  Lock,
  Unlock,
  KeyRound,
  Download,
  Share2,
  CloudCog,
  Copy,
  Check,
  Trash2,
  Wifi,
  WifiOff,
  Users,
  Sparkles,
  X,
} from 'lucide-react';

// ==========================================
// 1. Firebase 雙環境連線設定
// ==========================================
const envConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  appId: import.meta.env.VITE_FIREBASE_APP_ID,
};

const hasFirebaseEnv = Boolean(
  envConfig.apiKey && envConfig.projectId && envConfig.appId
);

const EVENT_ID = (import.meta.env.VITE_EVENT_ID || 'default-event').trim();
const QUESTIONS_COLLECTION = 'live_qa_questions';
const SETTINGS_COLLECTION = 'live_qa_settings';
const DEFAULT_ADMIN_PIN = '8888';

let dbInstance = null;
let authInstance = null;

if (hasFirebaseEnv) {
  const app = getApps().length ? getApps()[0] : initializeApp(envConfig);
  dbInstance = getFirestore(app);
  authInstance = getAuth(app);
}

// 產生 QR Code 圖片網址（使用公開 QR 產生服務）
function getQrCodeUrl(targetUrl) {
  return `https://api.qrserver.com/v1/create-qr-code/?size=220x220&margin=10&data=${encodeURIComponent(
    targetUrl
  )}`;
}

// 格式化時間戳記
function formatTime(ts) {
  if (!ts) return '剛剛';
  const date = typeof ts.toDate === 'function' ? ts.toDate() : new Date(ts);
  if (Number.isNaN(date.getTime())) return '剛剛';
  return date.toLocaleTimeString('zh-TW', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

// ==========================================
// 2. 主應用程式
// ==========================================
export default function App() {
  const urlParams = useMemo(
    () => new URLSearchParams(window.location.search),
    []
  );
  const initialAudienceLock = urlParams.get('mode') === 'audience';

  const [isAudienceLocked, setIsAudienceLocked] = useState(initialAudienceLock);
  const [activeTab, setActiveTab] = useState('audience'); // 'audience' | 'speaker' | 'admin'
  const [isOnline, setIsOnline] = useState(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [authReady, setAuthReady] = useState(!hasFirebaseEnv);
  const [questions, setQuestions] = useState([]);
  const [likedIds, setLikedIds] = useState(() => {
    try {
      const saved = localStorage.getItem(`liked_${EVENT_ID}`);
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });
  const [myQuestionIds, setMyQuestionIds] = useState(() => {
    try {
      const saved = localStorage.getItem(`my_q_${EVENT_ID}`);
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  // 後台密碼鎖狀態
  const [adminPin, setAdminPin] = useState(DEFAULT_ADMIN_PIN);
  const [isAdminUnlocked, setIsAdminUnlocked] = useState(false);
  const [pinModalOpen, setPinModalOpen] = useState(false);
  const [pinInput, setPinInput] = useState('');
  const [pinError, setPinError] = useState('');
  const [pendingTabAfterUnlock, setPendingTabAfterUnlock] = useState('admin');

  // 分享 QR Code 視窗
  const [shareModalOpen, setShareModalOpen] = useState(false);

  // 網路狀態監聽
  useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  // Firebase 匿名登入
  useEffect(() => {
    if (!hasFirebaseEnv || !authInstance) {
      setAuthReady(true);
      return;
    }

    const unsubAuth = onAuthStateChanged(authInstance, (user) => {
      if (user) {
        setAuthReady(true);
      } else {
        signInAnonymously(authInstance)
          .then(() => setAuthReady(true))
          .catch((err) => {
            console.error('匿名登入失敗：', err);
            setAuthReady(true);
          });
      }
    });

    return () => unsubAuth();
  }, []);

  // 即時監聽 Firestore 提問資料
  useEffect(() => {
    if (!hasFirebaseEnv || !dbInstance || !authReady) return;

    const q = query(
      collection(dbInstance, QUESTIONS_COLLECTION),
      where('eventId', '==', EVENT_ID)
    );

    const unsub = onSnapshot(
      q,
      (snapshot) => {
        const list = snapshot.docs.map((d) => ({
          id: d.id,
          ...d.data(),
        }));
        list.sort((a, b) => {
          const ta = a.createdAt?.toMillis ? a.createdAt.toMillis() : a.createdAt || 0;
          const tb = b.createdAt?.toMillis ? b.createdAt.toMillis() : b.createdAt || 0;
          return tb - ta;
        });
        setQuestions(list);
      },
      (err) => {
        console.error('即時監聽失敗：', err);
      }
    );

    return () => unsub();
  }, [authReady]);

  // 即時監聽後台管理密碼設定
  useEffect(() => {
    if (!hasFirebaseEnv || !dbInstance || !authReady) return;

    const settingsRef = doc(dbInstance, SETTINGS_COLLECTION, EVENT_ID);
    const unsub = onSnapshot(settingsRef, (snap) => {
      if (snap.exists() && snap.data()?.adminPin) {
        setAdminPin(String(snap.data().adminPin));
      }
    });

    return () => unsub();
  }, [authReady]);

  // 儲存本機已按讚與已提問紀錄
  useEffect(() => {
    try {
      localStorage.setItem(`liked_${EVENT_ID}`, JSON.stringify(likedIds));
    } catch {}
  }, [likedIds]);

  useEffect(() => {
    try {
      localStorage.setItem(`my_q_${EVENT_ID}`, JSON.stringify(myQuestionIds));
    } catch {}
  }, [myQuestionIds]);

  // 切換分頁（若前往後台且尚未解鎖，先跳出密碼鎖）
  const handleSelectTab = (tab) => {
    if (tab === 'admin' && !isAdminUnlocked) {
      setPendingTabAfterUnlock('admin');
      setPinInput('');
      setPinError('');
      setPinModalOpen(true);
      return;
    }
    setActiveTab(tab);
  };

  // 工作人員從純觀眾模式解鎖入口
  const handleStaffUnlockClick = () => {
    setPendingTabAfterUnlock(isAdminUnlocked ? 'admin' : 'admin');
    setPinInput('');
    setPinError('');
    setPinModalOpen(true);
  };

  // 驗證管理密碼
  const handleVerifyPin = (e) => {
    e.preventDefault();
    if (pinInput.trim() === String(adminPin)) {
      setIsAdminUnlocked(true);
      setIsAudienceLocked(false);
      setPinModalOpen(false);
      setPinError('');
      setActiveTab(pendingTabAfterUnlock);
    } else {
      setPinError('密碼錯誤，請重新輸入（預設初始密碼為 8888）');
    }
  };

  // 觀眾送出提問
  const handleSubmitQuestion = async ({ askerName, askerTitle, content }) => {
    if (!hasFirebaseEnv || !dbInstance) {
      throw new Error('尚未設定 Firebase 環境變數（VITE_FIREBASE_*）');
    }

    const docRef = await addDoc(collection(dbInstance, QUESTIONS_COLLECTION), {
      eventId: EVENT_ID,
      askerName: askerName.trim(),
      askerTitle: askerTitle.trim(),
      content: content.trim(),
      likes: 0,
      isPinned: false,
      isAnswered: false,
      createdAt: serverTimestamp(),
    });

    setMyQuestionIds((prev) => [docRef.id, ...prev]);
  };

  // 觀眾按讚附議（含 900ms 節流防連點）
  const [likeCooldownMap, setLikeCooldownMap] = useState({});

  const handleToggleLike = async (questionId) => {
    if (!hasFirebaseEnv || !dbInstance) return;
    if (likeCooldownMap[questionId]) return;

    setLikeCooldownMap((prev) => ({ ...prev, [questionId]: true }));
    setTimeout(() => {
      setLikeCooldownMap((prev) => {
        const copy = { ...prev };
        delete copy[questionId];
        return copy;
      });
    }, 900);

    const alreadyLiked = likedIds.includes(questionId);
    const delta = alreadyLiked ? -1 : 1;

    setLikedIds((prev) =>
      alreadyLiked ? prev.filter((id) => id !== questionId) : [...prev, questionId]
    );

    try {
      const qRef = doc(dbInstance, QUESTIONS_COLLECTION, questionId);
      await updateDoc(qRef, {
        likes: increment(delta),
      });
    } catch (err) {
      console.error('更新按讚失敗：', err);
    }
  };

  // 講者 / 後台狀態操作
  const handleTogglePin = async (item) => {
    if (!hasFirebaseEnv || !dbInstance) return;
    await updateDoc(doc(dbInstance, QUESTIONS_COLLECTION, item.id), {
      isPinned: !item.isPinned,
    });
  };

  const handleToggleAnswered = async (item) => {
    if (!hasFirebaseEnv || !dbInstance) return;
    await updateDoc(doc(dbInstance, QUESTIONS_COLLECTION, item.id), {
      isAnswered: !item.isAnswered,
      isPinned: !item.isAnswered ? false : item.isPinned,
    });
  };

  const handleDeleteQuestion = async (questionId) => {
    if (!hasFirebaseEnv || !dbInstance) return;
    await deleteDoc(doc(dbInstance, QUESTIONS_COLLECTION, questionId));
  };

  const handleUpdateAdminPin = async (newPin) => {
    const trimmed = String(newPin).trim();
    if (!trimmed || trimmed.length < 4) {
      throw new Error('管理密碼至少需要 4 個字元');
    }
    setAdminPin(trimmed);
    if (hasFirebaseEnv && dbInstance) {
      await setDoc(
        doc(dbInstance, SETTINGS_COLLECTION, EVENT_ID),
        { adminPin: trimmed, eventId: EVENT_ID, updatedAt: serverTimestamp() },
        { merge: true }
      );
    }
  };

  const audienceShareUrl = useMemo(() => {
    const url = new URL(window.location.href);
    url.searchParams.set('mode', 'audience');
    return url.toString();
  }, []);

  return (
    <div className="min-h-screen flex flex-col bg-slate-950 text-slate-100">
      {/* 頂部導覽列 */}
      <header className="sticky top-0 z-30 border-b border-slate-800/80 bg-slate-950/90 backdrop-blur">
        <div className="max-w-6xl mx-auto px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          {/* 品牌與場次資訊 */}
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-amber-500/15 border border-amber-400/30 flex items-center justify-center text-amber-400">
              <Sparkles className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="font-bold text-base sm:text-lg tracking-tight text-white">
                  演講即時互動提問
                </h1>
                <span className="text-xs px-2 py-0.5 rounded-full bg-slate-800 text-slate-300 border border-slate-700">
                  場次：{EVENT_ID}
                </span>
              </div>

              {/* 即時連線狀態燈號 */}
              <div className="flex items-center gap-1.5 text-xs mt-0.5">
                {isOnline && hasFirebaseEnv ? (
                  <>
                    <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
                    <span className="text-emerald-400 font-medium">
                      Firestore 即時同步中
                    </span>
                  </>
                ) : isOnline && !hasFirebaseEnv ? (
                  <>
                    <span className="w-2 h-2 rounded-full bg-amber-400" />
                    <span className="text-amber-300">
                      尚未填入 VITE_FIREBASE_* 環境變數（離線／待設定）
                    </span>
                  </>
                ) : (
                  <>
                    <WifiOff className="w-3.5 h-3.5 text-amber-400" />
                    <span className="text-amber-400">離線重連中</span>
                  </>
                )}
              </div>
            </div>
          </div>

          {/* 分頁切換（純觀眾鎖定模式下隱藏講者與後台） */}
          <div className="flex items-center gap-2">
            {!isAudienceLocked && (
              <nav className="flex items-center bg-slate-900 p-1 rounded-xl border border-slate-800">
                <button
                  type="button"
                  onClick={() => handleSelectTab('audience')}
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm font-medium transition ${
                    activeTab === 'audience'
                      ? 'bg-amber-500 text-slate-950 shadow'
                      : 'text-slate-300 hover:text-white'
                  }`}
                >
                  <MessageSquarePlus className="w-4 h-4" />
                  <span>觀眾提問</span>
                </button>

                <button
                  type="button"
                  onClick={() => handleSelectTab('speaker')}
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm font-medium transition ${
                    activeTab === 'speaker'
                      ? 'bg-sky-500 text-slate-950 shadow'
                      : 'text-slate-300 hover:text-white'
                  }`}
                >
                  <Presentation className="w-4 h-4" />
                  <span>講者畫面</span>
                </button>

                <button
                  type="button"
                  onClick={() => handleSelectTab('admin')}
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm font-medium transition ${
                    activeTab === 'admin'
                      ? 'bg-emerald-500 text-slate-950 shadow'
                      : 'text-slate-300 hover:text-white'
                  }`}
                >
                  <Database className="w-4 h-4" />
                  <span>後台資料</span>
                  {!isAdminUnlocked && <Lock className="w-3.5 h-3.5 opacity-75" />}
                </button>
              </nav>
            )}

            <button
              type="button"
              onClick={() => setShareModalOpen(true)}
              className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-sm font-medium text-slate-100 transition"
              title="分享觀眾提問 QR Code"
            >
              <Share2 className="w-4 h-4 text-amber-400" />
              <span className="hidden sm:inline">分享提問連結</span>
            </button>
          </div>
        </div>
      </header>

      {/* 未設定 Firebase 環境變數提示條 */}
      {!hasFirebaseEnv && (
        <div className="bg-amber-500/15 border-b border-amber-400/30 px-4 py-2.5 text-center text-xs sm:text-sm text-amber-200">
          偵測到尚未設定 <code className="px-1.5 py-0.5 rounded bg-slate-900 text-amber-300">VITE_FIREBASE_*</code> 環境變數。部署至 Cloudflare Pages 時請於環境變數填入 Firebase 金鑰即可啟用即時同步。
        </div>
      )}

      {/* 主要內容區 */}
      <main className="flex-1 max-w-6xl w-full mx-auto px-4 py-6">
        {isAudienceLocked || activeTab === 'audience' ? (
          <AudienceView
            questions={questions}
            likedIds={likedIds}
            myQuestionIds={myQuestionIds}
            onSubmitQuestion={handleSubmitQuestion}
            onToggleLike={handleToggleLike}
          />
        ) : activeTab === 'speaker' ? (
          <SpeakerLiveView
            questions={questions}
            onTogglePin={handleTogglePin}
            onToggleAnswered={handleToggleAnswered}
          />
        ) : (
          <AdminDashboardView
            questions={questions}
            adminPin={adminPin}
            onUpdatePin={handleUpdateAdminPin}
            onLockNow={() => {
              setIsAdminUnlocked(false);
              setActiveTab('audience');
            }}
            onTogglePin={handleTogglePin}
            onToggleAnswered={handleToggleAnswered}
            onDeleteQuestion={handleDeleteQuestion}
            onEnableAudienceLock={() => {
              setIsAudienceLocked(true);
              setActiveTab('audience');
            }}
          />
        )}
      </main>

      {/* 頁尾 */}
      <footer className="border-t border-slate-900 bg-slate-950 py-4 px-4 text-xs text-slate-500">
        <div className="max-w-6xl mx-auto flex flex-wrap items-center justify-between gap-2">
          <span>
            Live Q&amp;A 即時互動提問系統 · 講者畫面僅呈現問題文字，個資存放於後台
          </span>

          {isAudienceLocked ? (
            <button
              type="button"
              onClick={handleStaffUnlockClick}
              className="inline-flex items-center gap-1 text-slate-400 hover:text-amber-300 transition"
            >
              <Lock className="w-3.5 h-3.5" />
              <span>工作人員入口</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => {
                setIsAudienceLocked(true);
                setActiveTab('audience');
              }}
              className="inline-flex items-center gap-1 text-slate-400 hover:text-slate-200 transition"
            >
              <Users className="w-3.5 h-3.5" />
              <span>切換至純觀眾視角</span>
            </button>
          )}
        </div>
      </footer>

      {/* 管理密碼鎖 Modal */}
      {pinModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-sm rounded-2xl bg-slate-900 border border-slate-800 p-6 shadow-2xl">
            <div className="flex items-center justify-between mb-4">
              <div className="flex items-center gap-2 text-emerald-400 font-semibold">
                <Lock className="w-5 h-5" />
                <span>後台管理密碼驗證</span>
              </div>
              <button
                type="button"
                onClick={() => setPinModalOpen(false)}
                className="text-slate-400 hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <p className="text-xs text-slate-400 mb-4">
              請輸入主辦單位管理密碼以檢視提問者姓名、職稱與後台管理功能（預設初始密碼：<span className="text-slate-200 font-mono">8888</span>）。
            </p>

            <form onSubmit={handleVerifyPin} className="space-y-4">
              <div>
                <input
                  type="password"
                  value={pinInput}
                  onChange={(e) => setPinInput(e.target.value)}
                  placeholder="輸入管理密碼"
                  autoFocus
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-700 focus:border-emerald-400 focus:outline-none text-white tracking-widest"
                />
                {pinError && (
                  <p className="text-xs text-rose-400 mt-1.5">{pinError}</p>
                )}
              </div>

              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setPinModalOpen(false)}
                  className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-sm text-slate-300"
                >
                  取消
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-sm font-semibold text-slate-950"
                >
                  解鎖進入
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* 分享提問連結與 QR Code Modal */}
      {shareModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-2xl bg-slate-900 border border-slate-800 p-6 shadow-2xl">
            <div className="flex items-center justify-between mb-4">
              <div className="flex items-center gap-2 text-amber-400 font-semibold">
                <Share2 className="w-5 h-5" />
                <span>現場觀眾提問連結</span>
              </div>
              <button
                type="button"
                onClick={() => setShareModalOpen(false)}
                className="text-slate-400 hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <p className="text-xs text-slate-400 mb-4">
              此連結自動附帶 <code className="text-amber-300">?mode=audience</code>，觀眾掃碼後只會看到提問表單與熱門牆。
            </p>

            <div className="flex justify-center my-4">
              <div className="p-3 rounded-2xl bg-white">
                <img
                  src={getQrCodeUrl(audienceShareUrl)}
                  alt="觀眾提問 QR Code"
                  className="w-48 h-48 object-contain"
                />
              </div>
            </div>

            <CopyBox value={audienceShareUrl} label="觀眾提問網址" />
          </div>
        </div>
      )}
    </div>
  );
}

// ==========================================
// 3. 觀眾端視角（填寫提問 + 熱門附議牆）
// ==========================================
function AudienceView({
  questions,
  likedIds,
  myQuestionIds,
  onSubmitQuestion,
  onToggleLike,
}) {
  const [askerName, setAskerName] = useState('');
  const [askerTitle, setAskerTitle] = useState('');
  const [content, setContent] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState(null);
  const [sortBy, setSortBy] = useState('popular'); // 'popular' | 'latest'

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!askerName.trim() || !askerTitle.trim() || !content.trim()) {
      setFeedback({
        type: 'error',
        text: '請完整填寫您的姓名、職稱與問題內容。',
      });
      return;
    }

    setSubmitting(true);
    setFeedback(null);
    try {
      await onSubmitQuestion({ askerName, askerTitle, content });
      setContent('');
      setFeedback({
        type: 'success',
        text: '問題已即時送出！講者端已同步接收。',
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err?.message || '送出失敗，請稍後再試。',
      });
    } finally {
      setSubmitting(false);
    }
  };

  // 公開牆排序：熱門附議或最新提問
  const wallQuestions = useMemo(() => {
    const copy = [...questions];
    if (sortBy === 'popular') {
      copy.sort((a, b) => {
        const likeDiff = (b.likes || 0) - (a.likes || 0);
        if (likeDiff !== 0) return likeDiff;
        const ta = a.createdAt?.toMillis ? a.createdAt.toMillis() : a.createdAt || 0;
        const tb = b.createdAt?.toMillis ? b.createdAt.toMillis() : b.createdAt || 0;
        return tb - ta;
      });
    } else {
      copy.sort((a, b) => {
        const ta = a.createdAt?.toMillis ? a.createdAt.toMillis() : a.createdAt || 0;
        const tb = b.createdAt?.toMillis ? b.createdAt.toMillis() : b.createdAt || 0;
        return tb - ta;
      });
    }
    return copy;
  }, [questions, sortBy]);

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
      {/* 左側：填寫提問表單 */}
      <section className="lg:col-span-5">
        <div className="rounded-2xl bg-slate-900/90 border border-slate-800 p-5 sm:p-6 shadow-xl">
          <div className="flex items-center gap-2 text-amber-400 font-bold text-lg mb-1">
            <MessageSquarePlus className="w-5 h-5" />
            <span>我要提問</span>
          </div>
          <p className="text-xs text-slate-400 mb-5">
            姓名與職稱僅儲存於主辦單位後台；講者畫面與公開牆僅顯示問題內容。
          </p>

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">
                姓名 <span className="text-rose-400">*</span>
              </label>
              <input
                type="text"
                value={askerName}
                onChange={(e) => setAskerName(e.target.value)}
                placeholder="例如：王小明"
                required
                className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-700 focus:border-amber-400 focus:outline-none text-sm text-white"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">
                職稱 <span className="text-rose-400">*</span>
              </label>
              <input
                type="text"
                value={askerTitle}
                onChange={(e) => setAskerTitle(e.target.value)}
                placeholder="例如：產品經理 / 資深工程師"
                required
                className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-700 focus:border-amber-400 focus:outline-none text-sm text-white"
              />
            </div>

            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label className="text-xs font-medium text-slate-300">
                  問題內容 <span className="text-rose-400">*</span>
                </label>
                <span className="text-[11px] text-slate-500">
                  {content.length} / 1000
                </span>
              </div>
              <textarea
                rows={4}
                maxLength={1000}
                value={content}
                onChange={(e) => setContent(e.target.value)}
                placeholder="請輸入您想向講者請教的問題..."
                required
                className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-700 focus:border-amber-400 focus:outline-none text-sm text-white resize-none"
              />
            </div>

            {feedback && (
              <div
                className={`p-3 rounded-xl text-xs font-medium border ${
                  feedback.type === 'success'
                    ? 'bg-emerald-500/15 border-emerald-400/30 text-emerald-300'
                    : 'bg-rose-500/15 border-rose-400/30 text-rose-300'
                }`}
              >
                {feedback.text}
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="w-full py-3 rounded-xl bg-amber-500 hover:bg-amber-400 disabled:opacity-60 text-slate-950 font-bold text-sm transition shadow-lg shadow-amber-500/15"
            >
              {submitting ? '即時傳送中...' : '立即送出問題'}
            </button>
          </form>

          {/* 我已送出的問題狀態追蹤 */}
          {myQuestionIds.length > 0 && (
            <div className="mt-6 pt-5 border-t border-slate-800">
              <h3 className="text-xs font-semibold text-slate-400 uppercase tracking-wider mb-3">
                我送出的提問狀態
              </h3>
              <div className="space-y-2 max-h-48 overflow-y-auto pr-1">
                {questions
                  .filter((q) => myQuestionIds.includes(q.id))
                  .map((q) => (
                    <div
                      key={q.id}
                      className="p-3 rounded-xl bg-slate-950/80 border border-slate-800 text-xs flex items-start justify-between gap-2"
                    >
                      <p className="text-slate-200 line-clamp-2">{q.content}</p>
                      <span
                        className={`shrink-0 px-2 py-0.5 rounded-full text-[11px] font-medium ${
                          q.isAnswered
                            ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                            : q.isPinned
                            ? 'bg-amber-500/15 text-amber-300 border border-amber-500/30'
                            : 'bg-sky-500/15 text-sky-300 border border-sky-500/30'
                        }`}
                      >
                        {q.isAnswered ? '已回答' : q.isPinned ? '回答中' : '已送達'}
                      </span>
                    </div>
                  ))}
              </div>
            </div>
          )}
        </div>
      </section>

      {/* 右側：現場熱門提問牆（僅顯示問題文字與附議數，不顯示姓名職稱） */}
      <section className="lg:col-span-7">
        <div className="rounded-2xl bg-slate-900/70 border border-slate-800 p-5 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
            <div className="flex items-center gap-2">
              <Flame className="w-5 h-5 text-orange-400" />
              <h2 className="font-bold text-lg text-white">現場熱門提問牆</h2>
              <span className="text-xs px-2 py-0.5 rounded-full bg-slate-800 text-slate-300">
                {wallQuestions.length} 題
              </span>
            </div>

            <div className="flex items-center bg-slate-950 p-1 rounded-xl border border-slate-800 text-xs">
              <button
                type="button"
                onClick={() => setSortBy('popular')}
                className={`px-3 py-1.5 rounded-lg font-medium transition ${
                  sortBy === 'popular'
                    ? 'bg-orange-500 text-slate-950'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                🔥 熱門附議
              </button>
              <button
                type="button"
                onClick={() => setSortBy('latest')}
                className={`px-3 py-1.5 rounded-lg font-medium transition ${
                  sortBy === 'latest'
                    ? 'bg-sky-500 text-slate-950'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                🕒 最新提問
              </button>
            </div>
          </div>

          {wallQuestions.length === 0 ? (
            <div className="py-16 text-center text-slate-500 text-sm">
              目前還沒有提問，成為第一位發問的聽眾吧！
            </div>
          ) : (
            <div className="space-y-3">
              {wallQuestions.map((item) => {
                const isLiked = likedIds.includes(item.id);
                return (
                  <div
                    key={item.id}
                    className={`p-4 rounded-2xl border transition flex items-start justify-between gap-4 ${
                      item.isPinned
                        ? 'bg-amber-500/10 border-amber-400/50'
                        : item.isAnswered
                        ? 'bg-slate-950/50 border-slate-800/70 opacity-75'
                        : 'bg-slate-950 border-slate-800 hover:border-slate-700'
                    }`}
                  >
                    <div className="space-y-2 min-w-0">
                      <div className="flex flex-wrap items-center gap-2 text-[11px]">
                        {item.isPinned && (
                          <span className="px-2 py-0.5 rounded-full bg-amber-400 text-slate-950 font-bold">
                            講者正在回答
                          </span>
                        )}
                        {item.isAnswered && (
                          <span className="px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                            ✓ 已回答
                          </span>
                        )}
                        <span className="text-slate-500">
                          {formatTime(item.createdAt)}
                        </span>
                      </div>

                      <p className="text-sm sm:text-base text-slate-100 leading-relaxed break-words">
                        {item.content}
                      </p>
                    </div>

                    <button
                      type="button"
                      onClick={() => onToggleLike(item.id)}
                      className={`shrink-0 flex flex-col items-center justify-center min-w-[60px] py-2 px-3 rounded-xl border transition ${
                        isLiked
                          ? 'bg-orange-500/20 border-orange-400 text-orange-300'
                          : 'bg-slate-900 border-slate-700 text-slate-300 hover:border-orange-400/60 hover:text-orange-300'
                      }`}
                      aria-label="按讚附議"
                    >
                      <ThumbsUp
                        className={`w-4 h-4 mb-1 ${isLiked ? 'fill-current' : ''}`}
                      />
                      <span className="text-xs font-bold tabular-nums">
                        {item.likes || 0}
                      </span>
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </section>
    </div>
  );
}

// ==========================================
// 4. 講者即時畫面（嚴格僅顯示問題內容文字）
// ==========================================
function SpeakerLiveView({ questions, onTogglePin, onToggleAnswered }) {
  const [fontSize, setFontSize] = useState('lg'); // 'md' | 'lg' | 'xl'
  const [sortMode, setSortMode] = useState('popular'); // 'popular' | 'latest'
  const [hideAnswered, setHideAnswered] = useState(false);
  const [focusQuestion, setFocusQuestion] = useState(null);

  const sortedQuestions = useMemo(() => {
    const filtered = hideAnswered
      ? questions.filter((q) => !q.isAnswered)
      : [...questions];

    filtered.sort((a, b) => {
      if (a.isPinned && !b.isPinned) return -1;
      if (!a.isPinned && b.isPinned) return 1;

      if (a.isAnswered && !b.isAnswered) return 1;
      if (!a.isAnswered && b.isAnswered) return -1;

      if (sortMode === 'popular') {
        const likeDiff = (b.likes || 0) - (a.likes || 0);
        if (likeDiff !== 0) return likeDiff;
      }

      const ta = a.createdAt?.toMillis ? a.createdAt.toMillis() : a.createdAt || 0;
      const tb = b.createdAt?.toMillis ? b.createdAt.toMillis() : b.createdAt || 0;
      return tb - ta;
    });

    return filtered;
  }, [questions, sortMode, hideAnswered]);

  const fontSizeClass =
    fontSize === 'xl'
      ? 'text-2xl sm:text-3xl leading-snug'
      : fontSize === 'lg'
      ? 'text-xl sm:text-2xl leading-normal'
      : 'text-base sm:text-lg leading-relaxed';

  return (
    <div className="space-y-5">
      {/* 講者控制工具列 */}
      <div className="rounded-2xl bg-slate-900 border border-slate-800 p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-semibold text-sky-400 px-2.5 py-1 rounded-lg bg-sky-500/10 border border-sky-500/20">
            講者即時提問牆（僅顯示問題文字）
          </span>

          <div className="flex items-center bg-slate-950 p-1 rounded-xl border border-slate-800 text-xs">
            <button
              type="button"
              onClick={() => setSortMode('popular')}
              className={`px-2.5 py-1 rounded-lg font-medium ${
                sortMode === 'popular'
                  ? 'bg-orange-500 text-slate-950'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              🔥 依熱門度
            </button>
            <button
              type="button"
              onClick={() => setSortMode('latest')}
              className={`px-2.5 py-1 rounded-lg font-medium ${
                sortMode === 'latest'
                  ? 'bg-sky-500 text-slate-950'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              🕒 依最新
            </button>
          </div>

          <button
            type="button"
            onClick={() => setHideAnswered((v) => !v)}
            className={`px-3 py-1.5 rounded-xl text-xs font-medium border transition ${
              hideAnswered
                ? 'bg-emerald-500/15 border-emerald-400/40 text-emerald-300'
                : 'bg-slate-950 border-slate-800 text-slate-300 hover:text-white'
            }`}
          >
            {hideAnswered ? '已隱藏已回答' : '隱藏已回答'}
          </button>
        </div>

        {/* 字級切換 */}
        <div className="flex items-center gap-1.5 text-xs">
          <span className="text-slate-400 mr-1">字級：</span>
          {[
            { key: 'md', label: '中' },
            { key: 'lg', label: '大' },
            { key: 'xl', label: '特大' },
          ].map((sz) => (
            <button
              key={sz.key}
              type="button"
              onClick={() => setFontSize(sz.key)}
              className={`px-3 py-1.5 rounded-lg font-semibold border transition ${
                fontSize === sz.key
                  ? 'bg-sky-500 border-sky-400 text-slate-950'
                  : 'bg-slate-950 border-slate-800 text-slate-300 hover:text-white'
              }`}
            >
              {sz.label}
            </button>
          ))}
        </div>
      </div>

      {/* 講者問題列表 */}
      {sortedQuestions.length === 0 ? (
        <div className="rounded-2xl bg-slate-900/60 border border-slate-800 py-20 text-center text-slate-400">
          目前沒有符合條件的即時提問
        </div>
      ) : (
        <div className="space-y-4">
          {sortedQuestions.map((item) => (
            <div
              key={item.id}
              className={`rounded-2xl border p-5 sm:p-6 transition ${
                item.isPinned
                  ? 'bg-amber-500/15 border-amber-400 shadow-lg shadow-amber-500/10'
                  : item.isAnswered
                  ? 'bg-slate-900/40 border-slate-800/60 opacity-65'
                  : 'bg-slate-900 border-slate-800'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
                <div className="flex items-center gap-2">
                  {item.isPinned && (
                    <span className="px-2.5 py-0.5 rounded-full bg-amber-400 text-slate-950 text-xs font-bold">
                      📌 置頂回答中
                    </span>
                  )}
                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-orange-500/15 text-orange-300 border border-orange-500/30 text-xs font-semibold">
                    <Flame className="w-3.5 h-3.5" />
                    {item.likes || 0} 人附議
                  </span>
                  {item.isAnswered && (
                    <span className="px-2.5 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 text-xs">
                      ✓ 已回答
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => onTogglePin(item)}
                    className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-xl text-xs font-medium border transition ${
                      item.isPinned
                        ? 'bg-amber-400 text-slate-950 border-amber-300'
                        : 'bg-slate-950 text-slate-300 border-slate-700 hover:border-amber-400'
                    }`}
                  >
                    <Pin className="w-3.5 h-3.5" />
                    <span>{item.isPinned ? '取消置頂' : '置頂'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => onToggleAnswered(item)}
                    className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-xl text-xs font-medium border transition ${
                      item.isAnswered
                        ? 'bg-emerald-500 text-slate-950 border-emerald-400'
                        : 'bg-slate-950 text-slate-300 border-slate-700 hover:border-emerald-400'
                    }`}
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>{item.isAnswered ? '標記未答' : '已回答'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setFocusQuestion(item)}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl text-xs font-medium bg-sky-500/15 text-sky-300 border border-sky-500/30 hover:bg-sky-500/25 transition"
                  >
                    <Maximize2 className="w-3.5 h-3.5" />
                    <span>放大</span>
                  </button>
                </div>
              </div>

              <p
                onClick={() => setFocusQuestion(item)}
                className={`${fontSizeClass} font-medium text-white cursor-pointer break-words`}
              >
                {item.content}
              </p>
            </div>
          ))}
        </div>
      )}

      {/* 舞台全螢幕專注放大模式（僅顯示問題內容文字與附議數） */}
      {focusQuestion && (
        <div className="fixed inset-0 z-50 bg-slate-950 flex flex-col justify-between p-6 sm:p-12">
          <div className="flex items-center justify-between">
            <span className="inline-flex items-center gap-2 px-4 py-1.5 rounded-full bg-orange-500/15 text-orange-300 border border-orange-500/30 text-sm font-semibold">
              <Flame className="w-4 h-4" />
              {focusQuestion.likes || 0} 人附議
            </span>

            <button
              type="button"
              onClick={() => setFocusQuestion(null)}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-sm font-medium text-white"
            >
              <Minimize2 className="w-4 h-4" />
              <span>退出全螢幕</span>
            </button>
          </div>

          <div className="my-auto max-w-5xl mx-auto w-full text-center py-8">
            <p className="text-3xl sm:text-5xl md:text-6xl font-bold text-white leading-tight break-words">
              {focusQuestion.content}
            </p>
          </div>

          <div className="text-center text-xs text-slate-500">
            講者專注模式 · 點擊右上角退出全螢幕
          </div>
        </div>
      )}
    </div>
  );
}

// ==========================================
// 5. 後台管理介面（完整個資、密碼修改、CSV 匯出、部署精靈）
// ==========================================
function AdminDashboardView({
  questions,
  adminPin,
  onUpdatePin,
  onLockNow,
  onTogglePin,
  onToggleAnswered,
  onDeleteQuestion,
  onEnableAudienceLock,
}) {
  const [newPin, setNewPin] = useState('');
  const [pinMsg, setPinMsg] = useState('');
  const [showDeployWizard, setShowDeployWizard] = useState(false);

  const handleSavePin = async (e) => {
    e.preventDefault();
    setPinMsg('');
    try {
      await onUpdatePin(newPin);
      setNewPin('');
      setPinMsg('管理密碼已更新並同步！');
    } catch (err) {
      setPinMsg(err.message || '更新失敗');
    }
  };

  // 匯出 CSV
  const handleExportCsv = () => {
    const headers = [
      '提問時間',
      '姓名',
      '職稱',
      '問題內容',
      '附議讚數',
      '置頂狀態',
      '回答狀態',
    ];
    const rows = questions.map((q) => [
      formatTime(q.createdAt),
      q.askerName || '',
      q.askerTitle || '',
      (q.content || '').replace(/\r?\n/g, ' '),
      q.likes || 0,
      q.isPinned ? '是' : '否',
      q.isAnswered ? '已回答' : '未回答',
    ]);

    const csvContent =
      '\uFEFF' +
      [headers, ...rows]
        .map((r) =>
          r.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(',')
        )
        .join('\n');

    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `live-qa-${EVENT_ID}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      {/* 後台上方操作列 */}
      <div className="rounded-2xl bg-slate-900 border border-slate-800 p-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-bold text-white flex items-center gap-2">
            <Database className="w-5 h-5 text-emerald-400" />
            <span>後台提問資料管理</span>
          </h2>
          <p className="text-xs text-slate-400 mt-1">
            共 {questions.length} 筆提問 · 總附議數{' '}
            {questions.reduce((acc, q) => acc + (q.likes || 0), 0)}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setShowDeployWizard((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-bold transition"
          >
            <CloudCog className="w-4 h-4" />
            <span>☁️ 雲端部署精靈</span>
          </button>

          <button
            type="button"
            onClick={handleExportCsv}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 border border-emerald-500/30 text-xs font-semibold transition"
          >
            <Download className="w-4 h-4" />
            <span>匯出 CSV</span>
          </button>

          <button
            type="button"
            onClick={onEnableAudienceLock}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-medium transition"
          >
            <Users className="w-4 h-4" />
            <span>鎖定純觀眾模式</span>
          </button>

          <button
            type="button"
            onClick={onLockNow}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 border border-rose-500/30 text-xs font-semibold transition"
          >
            <Unlock className="w-4 h-4" />
            <span>立即上鎖</span>
          </button>
        </div>
      </div>

      {/* 修改管理密碼區塊 */}
      <div className="rounded-2xl bg-slate-900/80 border border-slate-800 p-5">
        <div className="flex items-center gap-2 text-sm font-semibold text-slate-200 mb-3">
          <KeyRound className="w-4 h-4 text-emerald-400" />
          <span>修改後台管理密碼</span>
          <span className="text-xs text-slate-500 font-normal">
            （目前密碼：{adminPin}）
          </span>
        </div>

        <form onSubmit={handleSavePin} className="flex flex-wrap items-center gap-3">
          <input
            type="text"
            value={newPin}
            onChange={(e) => setNewPin(e.target.value)}
            placeholder="輸入新密碼（至少 4 碼）"
            className="px-3.5 py-2 rounded-xl bg-slate-950 border border-slate-700 focus:border-emerald-400 focus:outline-none text-sm text-white"
          />
          <button
            type="submit"
            className="px-4 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-bold transition"
          >
            儲存新密碼
          </button>
          {pinMsg && <span className="text-xs text-emerald-300">{pinMsg}</span>}
        </form>
      </div>

      {/* 雲端部署精靈 */}
      {showDeployWizard && <CloudDeployWizard />}

      {/* 完整提問資料表格 */}
      <div className="rounded-2xl bg-slate-900 border border-slate-800 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="border-b border-slate-800 bg-slate-950/70 text-xs text-slate-400">
                <th className="py-3 px-4">時間</th>
                <th className="py-3 px-4">姓名</th>
                <th className="py-3 px-4">職稱</th>
                <th className="py-3 px-4">問題內容</th>
                <th className="py-3 px-4">附議</th>
                <th className="py-3 px-4">狀態</th>
                <th className="py-3 px-4 text-right">管理</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {questions.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-12 text-center text-slate-500">
                    尚無提問紀錄
                  </td>
                </tr>
              ) : (
                questions.map((q) => (
                  <tr key={q.id} className="hover:bg-slate-800/30">
                    <td className="py-3 px-4 text-xs text-slate-400 whitespace-nowrap">
                      {formatTime(q.createdAt)}
                    </td>
                    <td className="py-3 px-4 font-medium text-white whitespace-nowrap">
                      {q.askerName}
                    </td>
                    <td className="py-3 px-4 text-slate-300 whitespace-nowrap">
                      {q.askerTitle}
                    </td>
                    <td className="py-3 px-4 text-slate-100 max-w-md break-words">
                      {q.content}
                    </td>
                    <td className="py-3 px-4 font-bold text-orange-300 whitespace-nowrap">
                      🔥 {q.likes || 0}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap text-xs">
                      {q.isAnswered ? (
                        <span className="px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                          已回答
                        </span>
                      ) : q.isPinned ? (
                        <span className="px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-300 border border-amber-500/30">
                          置頂中
                        </span>
                      ) : (
                        <span className="px-2 py-0.5 rounded-full bg-slate-800 text-slate-300">
                          待回答
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => onTogglePin(q)}
                          className="p-1.5 rounded-lg bg-slate-800 hover:bg-amber-500/20 text-slate-300 hover:text-amber-300"
                          title="置頂/取消置頂"
                        >
                          <Pin className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onToggleAnswered(q)}
                          className="p-1.5 rounded-lg bg-slate-800 hover:bg-emerald-500/20 text-slate-300 hover:text-emerald-300"
                          title="標記已回答"
                        >
                          <CheckCircle2 className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeleteQuestion(q.id)}
                          className="p-1.5 rounded-lg bg-slate-800 hover:bg-rose-500/20 text-slate-300 hover:text-rose-400"
                          title="刪除提問"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

// ==========================================
// 6. 雲端部署精靈（Cloudflare Pages + Firebase）
// ==========================================
const FIRESTORE_RULES_SNIPPET = `rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    match /{document=**} {
      allow read, write: if false;
    }

    match /live_qa_questions/{questionId} {
      allow read: if request.auth != null;
      allow create: if request.auth != null
        && request.resource.data.content is string
        && request.resource.data.content.size() > 0
        && request.resource.data.content.size() <= 1000
        && request.resource.data.askerName is string
        && request.resource.data.askerTitle is string
        && request.resource.data.likes == 0;
      allow update: if request.auth != null;
      allow delete: if request.auth != null;
    }

    match /live_qa_settings/{eventId} {
      allow read, write: if request.auth != null;
    }
  }
}`;

function CloudDeployWizard() {
  const [rawConfig, setRawConfig] = useState('');
  const [parsedEnvText, setParsedEnvText] = useState('');

  const handleParseConfig = () => {
    const extract = (key) => {
      const match = rawConfig.match(
        new RegExp(`['"]?${key}['"]?\\s*[:=]\\s*['"]([^'"]+)['"]`)
      );
      return match ? match[1] : '';
    };

    const lines = [
      `VITE_FIREBASE_API_KEY=${extract('apiKey')}`,
      `VITE_FIREBASE_AUTH_DOMAIN=${extract('authDomain')}`,
      `VITE_FIREBASE_PROJECT_ID=${extract('projectId')}`,
      `VITE_FIREBASE_STORAGE_BUCKET=${extract('storageBucket')}`,
      `VITE_FIREBASE_MESSAGING_SENDER_ID=${extract('messagingSenderId')}`,
      `VITE_FIREBASE_APP_ID=${extract('appId')}`,
      `VITE_EVENT_ID=2026-keynote`,
    ];
    setParsedEnvText(lines.join('\n'));
  };

  return (
    <div className="rounded-2xl bg-slate-950 border border-amber-500/30 p-5 space-y-5">
      <div className="flex items-center gap-2 text-amber-400 font-bold">
        <CloudCog className="w-5 h-5" />
        <span>Cloudflare Pages + Firebase 雲端部署精靈</span>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="space-y-3">
          <label className="block text-xs font-semibold text-slate-300">
            ① 貼上 Firebase <code>firebaseConfig</code> 轉為環境變數
          </label>
          <textarea
            rows={5}
            value={rawConfig}
            onChange={(e) => setRawConfig(e.target.value)}
            placeholder='貼上 const firebaseConfig = { apiKey: "...", ... };'
            className="w-full p-3 rounded-xl bg-slate-900 border border-slate-700 text-xs font-mono text-slate-200 focus:border-amber-400 focus:outline-none"
          />
          <button
            type="button"
            onClick={handleParseConfig}
            className="px-3.5 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-bold"
          >
            轉換為 VITE_FIREBASE_*
          </button>

          {parsedEnvText && (
            <CopyBox value={parsedEnvText} label="Cloudflare Pages 環境變數" />
          )}
        </div>

        <div className="space-y-3">
          <label className="block text-xs font-semibold text-slate-300">
            ② Firestore 安全規則（<code>firestore.rules</code>）
          </label>
          <CopyBox value={FIRESTORE_RULES_SNIPPET} label="firestore.rules 內容" />
        </div>
      </div>
    </div>
  );
}

function CopyBox({ value, label }) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {}
  };

  return (
    <div className="rounded-xl bg-slate-900 border border-slate-800 p-3 space-y-2">
      <div className="flex items-center justify-between text-xs text-slate-400">
        <span>{label}</span>
        <button
          type="button"
          onClick={handleCopy}
          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200"
        >
          {copied ? (
            <>
              <Check className="w-3.5 h-3.5 text-emerald-400" />
              <span className="text-emerald-400">已複製</span>
            </>
          ) : (
            <>
              <Copy className="w-3.5 h-3.5" />
              <span>複製</span>
            </>
          )}
        </button>
      </div>
      <pre className="text-xs font-mono text-slate-200 overflow-x-auto max-h-48 whitespace-pre-wrap break-all">
        {value}
      </pre>
    </div>
  );
}