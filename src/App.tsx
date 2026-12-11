import { useCallback, useEffect, useState } from 'react';
import { AlphaStatusModal } from './components/AlphaStatusModal';
import { AppErrorBoundary } from './components/AppErrorBoundary';
import { ChangelogPage } from './components/ChangelogPage';
import { ChatRoomsView } from './components/ChatRoomsView';
import { CustomTriggerModal } from './components/CustomTriggerModal';
import { LegalPage } from './components/LegalPage';
import { MenfessBoardTimeline } from './components/MenfessBoardTimeline';
import { MenfessFooter } from './components/MenfessFooter';
import { MenfessTopBar } from './components/MenfessTopBar';
import { MobileBottomNav } from './components/MobileBottomNav';
import { OfflineNotice } from './components/OfflineNotice';
import { PrivateLinksHub } from './components/PrivateLinksHub';
import { PrivateLinkView } from './components/PrivateLinkView';
import { PWAInstallModal } from './components/PWAInstallModal';
import { QaInboxView } from './components/QaInboxView';
import { SsoModal } from './components/SsoModal';
import { UtilityBar } from './components/UtilityBar';
import { VisualCardStudio } from './components/VisualCardStudio';
import { useLanguage } from './hooks/useLanguage';
import { useMenfessRouter } from './hooks/useMenfessRouter';
import { usePWAInstall } from './hooks/usePWAInstall';
import { useRouteSeo } from './hooks/useRouteSeo';
import { useTheme } from './hooks/useTheme';
import { useVzSso } from './hooks/useVzSso';
import {
  addMenfessReply,
  answerQaMessage,
  createChatRoom,
  createMenfessPost,
  createQaMessage,
  likeMenfessPost,
  loadMenfessPosts,
  loadQaMessages,
  loadRoomsAndMessages,
  publishScheduledPostNow,
  reactToRoomMessage,
  sendRoomMessage,
  setQaMessageVisibility,
  subscribeSyncEvents,
} from './lib/menfessStore';
import { loadCustomTriggers } from './lib/customTriggerStore';
import { loadMyPrivateLinks } from './lib/privateLinkStore';
import type {
  AbusePrefill,
  ChatMessage,
  ChatRoom,
  CustomTrigger,
  MenfessPost,
  PrivateLink,
  QaMessage,
  VisualCardDraft,
} from './types/menfess';

export default function App() {
  const { theme, setTheme } = useTheme();
  const { lang, setLang } = useLanguage();
  const { route, navigate, replacePath } = useMenfessRouter();
  const {
    account,
    anonAlias,
    isAuthLoading,
    authError,
    loginWithVzAccount,
    signupWithVzAccount,
    logoutWithVzAccount,
    resetLocalAuthSession,
    updateProfileHandle,
    addBlockedWord,
    removeBlockedWord,
    setAnonAlias,
    rerollAnonAlias,
  } = useVzSso();

  const [posts, setPosts] = useState<MenfessPost[]>([]);
  const [qaMessages, setQaMessages] = useState<QaMessage[]>([]);
  const [rooms, setRooms] = useState<ChatRoom[]>([]);
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [privateLinks, setPrivateLinks] = useState<PrivateLink[]>([]);
  const [customTriggers, setCustomTriggers] = useState<CustomTrigger[]>([]);

  const {
    canNativeInstall,
    platform: pwaPlatform,
    showInstallAction,
    triggerInstall,
  } = usePWAInstall();

  const [ssoModalOpen, setSsoModalOpen] = useState(false);
  const [triggerModalOpen, setTriggerModalOpen] = useState(false);
  const [alphaModalOpen, setAlphaModalOpen] = useState(false);
  const [installModalOpen, setInstallModalOpen] = useState(false);
  const [pickedTriggerSignal, setPickedTriggerSignal] = useState<{
    tag: string;
    seq: number;
  } | null>(null);
  const [cardDraft, setCardDraft] = useState<VisualCardDraft | null>(null);
  const [abusePrefill, setAbusePrefill] = useState<AbusePrefill | null>(null);

  const viewerHandle = account.isAuthenticated ? account.username : null;

  const refreshPosts = useCallback(async () => {
    const res = await loadMenfessPosts(viewerHandle);
    setPosts(res.posts);
  }, [viewerHandle]);

  const refreshQa = useCallback(async () => {
    const res = await loadQaMessages(viewerHandle);
    setQaMessages(res.messages);
  }, [viewerHandle]);

  const activeRoomSlug = route.view === 'rooms' ? route.roomSlug || undefined : undefined;

  const refreshRooms = useCallback(async () => {
    const res = await loadRoomsAndMessages(activeRoomSlug);
    setRooms(res.rooms);
    setChatMessages(res.messages);
  }, [activeRoomSlug]);

  const refreshPrivateLinks = useCallback(async () => {
    const res = await loadMyPrivateLinks(viewerHandle);
    setPrivateLinks(res.links);
  }, [viewerHandle]);

  const refreshCustomTriggers = useCallback(async () => {
    const res = await loadCustomTriggers(viewerHandle);
    setCustomTriggers(res.triggers);
  }, [viewerHandle]);

  // Initial load + BroadcastChannel cross-tab real-time sync
  useEffect(() => {
    void refreshPosts();
    void refreshQa();
    void refreshRooms();
    void refreshPrivateLinks();
    void refreshCustomTriggers();

    const unsubscribe = subscribeSyncEvents((topic) => {
      if (topic === 'posts') void refreshPosts();
      if (topic === 'qa') void refreshQa();
      if (topic === 'rooms') void refreshRooms();
      if (topic === 'private_links') void refreshPrivateLinks();
      if (topic === 'triggers') {
        void refreshCustomTriggers();
        void refreshPosts();
      }
    });

    // Check due scheduled drops every 30s
    const scheduleTimer = window.setInterval(() => {
      void refreshPosts();
      void refreshQa();
    }, 30_000);

    return () => {
      unsubscribe();
      window.clearInterval(scheduleTimer);
    };
  }, [refreshPosts, refreshQa, refreshRooms, refreshPrivateLinks, refreshCustomTriggers]);

  // Lightweight polling when inside Chat Rooms (syncs remote Cloudflare D1 messages)
  useEffect(() => {
    if (route.view !== 'rooms') return;
    const poll = window.setInterval(() => {
      void refreshRooms();
    }, 8_000);
    return () => window.clearInterval(poll);
  }, [route.view, refreshRooms]);

  // Dynamic per-route SEO (title, description, robots noindex for private links, canonical, OG/Twitter, JSON-LD)
  useRouteSeo(route, lang);

  const handleInstallApp = useCallback(async () => {
    const result = await triggerInstall();
    if (result === 'guide') {
      setInstallModalOpen(true);
    }
  }, [triggerInstall]);

  const handleOpenCardStudio = (draft: VisualCardDraft) => {
    setCardDraft(draft);
    navigate('/cards');
  };

  const handleReportAbuse = (prefill: AbusePrefill) => {
    setAbusePrefill(prefill);
    navigate('/legal/abuse');
  };

  return (
    <div className="min-h-[100dvh] flex flex-col bg-[#FAFAFA] text-slate-900 dark:bg-[#0B0D11] dark:text-slate-100">
      <MenfessTopBar
        lang={lang}
        onChangeLang={setLang}
        theme={theme}
        onChangeTheme={setTheme}
        route={route}
        onNavigate={navigate}
        account={account}
        onOpenSsoModal={() => setSsoModalOpen(true)}
        showInstallAction={showInstallAction}
        onInstallApp={() => {
          void handleInstallApp();
        }}
      />

      <UtilityBar
        lang={lang}
        onChangeLang={setLang}
        theme={theme}
        onChangeTheme={setTheme}
        onOpenAlphaModal={() => setAlphaModalOpen(true)}
        showInstallAction={showInstallAction}
        onInstallApp={() => {
          void handleInstallApp();
        }}
      />

      <main className="flex-1">
        <AppErrorBoundary
          lang={lang}
          resetKey={route.pathname}
          onGoHome={() => navigate('/')}
        >
        {route.view === 'timeline' && (
          <MenfessBoardTimeline
            lang={lang}
            posts={posts}
            account={account}
            customTriggers={customTriggers}
            pickedTriggerSignal={pickedTriggerSignal}
            onOpenTriggerManager={() => setTriggerModalOpen(true)}
            onCreatePost={async (input) => {
              await createMenfessPost({
                ...input,
                actorHandle: viewerHandle,
              });
              await refreshPosts();
            }}
            onPublishScheduledNow={async (postId) => {
              await publishScheduledPostNow(postId);
              await refreshPosts();
            }}
            onLikePost={async (postId) => {
              setPosts((prev) =>
                prev.map((p) =>
                  p.id === postId ? { ...p, likesCount: p.likesCount + 1 } : p
                )
              );
              await likeMenfessPost(postId);
              await refreshPosts();
            }}
            onAddReply={async (input) => {
              await addMenfessReply(input);
              await refreshPosts();
            }}
            onCreateCard={handleOpenCardStudio}
            onReportAbuse={handleReportAbuse}
            onOpenInboxHandle={(handle) => navigate(`/@${handle}`)}
            onOpenSsoModal={() => setSsoModalOpen(true)}
          />
        )}

        {route.view === 'private_hub' && (
          <PrivateLinksHub
            lang={lang}
            links={privateLinks}
            account={account}
            onRefresh={refreshPrivateLinks}
            onNavigate={navigate}
            onOpenSsoModal={() => setSsoModalOpen(true)}
          />
        )}

        {route.view === 'private_link' && route.privateSlug && (
          <PrivateLinkView
            lang={lang}
            slug={route.privateSlug}
            routePrefix={route.privatePrefix}
            account={account}
            anonAlias={anonAlias}
            customTriggers={customTriggers}
            pickedTriggerSignal={pickedTriggerSignal}
            onOpenTriggerManager={() => setTriggerModalOpen(true)}
            onChangeAnonAlias={setAnonAlias}
            onRerollAlias={rerollAnonAlias}
            onNavigate={navigate}
            onReplacePath={replacePath}
            onCreateCard={handleOpenCardStudio}
            onReportAbuse={handleReportAbuse}
            onVaultChanged={refreshPrivateLinks}
          />
        )}

        {route.view === 'inbox' && (
          <QaInboxView
            lang={lang}
            messages={qaMessages}
            activeUsername={route.inboxUsername}
            account={account}
            onNavigate={navigate}
            onCreateQa={async (input) => {
              await createQaMessage(input);
              await refreshQa();
            }}
            onAnswerQa={async (input) => {
              await answerQaMessage(input);
              await refreshQa();
              if (input.crossPostToTimeline) {
                await refreshPosts();
              }
            }}
            onToggleVisibility={async (input) => {
              await setQaMessageVisibility(input);
              await refreshQa();
            }}
            onAddBlockedWord={addBlockedWord}
            onRemoveBlockedWord={removeBlockedWord}
            onCreateCard={handleOpenCardStudio}
            onReportAbuse={handleReportAbuse}
            onOpenSsoModal={() => setSsoModalOpen(true)}
          />
        )}

        {route.view === 'rooms' && (
          <ChatRoomsView
            lang={lang}
            rooms={rooms}
            messages={chatMessages}
            activeRoomSlug={route.roomSlug}
            account={account}
            anonAlias={anonAlias}
            onChangeAnonAlias={setAnonAlias}
            onRerollAlias={rerollAnonAlias}
            onSelectRoom={(slug) => navigate(`/rooms/${slug}`)}
            onCreateRoom={async (input) => {
              const room = await createChatRoom(input);
              await refreshRooms();
              return room;
            }}
            onSendMessage={async (input) => {
              await sendRoomMessage(input);
              await refreshRooms();
            }}
            onReactMessage={async (messageId, emoji) => {
              await reactToRoomMessage(messageId, emoji);
              await refreshRooms();
            }}
            onReportAbuse={handleReportAbuse}
          />
        )}

        {route.view === 'cards' && (
          <VisualCardStudio lang={lang} initialDraft={cardDraft} />
        )}

        {route.view === 'changelog' && (
          <ChangelogPage
            lang={lang}
            onNavigate={navigate}
            onReportBug={handleReportAbuse}
          />
        )}

        {route.view === 'legal' && (
          <LegalPage
            lang={lang}
            activeTab={route.legalTab}
            onNavigate={navigate}
            prefill={abusePrefill}
          />
        )}
        </AppErrorBoundary>
      </main>

      <MenfessFooter lang={lang} onNavigate={navigate} />

      <SsoModal
        open={ssoModalOpen}
        lang={lang}
        account={account}
        isLoading={isAuthLoading}
        authError={authError}
        onClose={() => setSsoModalOpen(false)}
        onLoginVz={loginWithVzAccount}
        onSignupVz={signupWithVzAccount}
        onLogoutVz={logoutWithVzAccount}
        onResetSession={resetLocalAuthSession}
        onUpdateHandle={updateProfileHandle}
        onHandleRenamed={(previousHandle, nextHandle) => {
          if (
            route.view === 'inbox' &&
            route.inboxUsername &&
            route.inboxUsername.toLowerCase() === previousHandle.toLowerCase()
          ) {
            replacePath(`/@${nextHandle}`);
          }
          void refreshCustomTriggers();
          void refreshPosts();
          void refreshQa();
        }}
        onOpenMyInbox={(handle) => navigate(`/@${handle}`)}
      />

      <CustomTriggerModal
        open={triggerModalOpen}
        lang={lang}
        account={account}
        triggers={customTriggers}
        onClose={() => setTriggerModalOpen(false)}
        onOpenSsoModal={() => setSsoModalOpen(true)}
        onSelectTrigger={(displayTag) =>
          setPickedTriggerSignal((prev) => ({ tag: displayTag, seq: (prev?.seq || 0) + 1 }))
        }
        onRefreshTriggers={async () => {
          await refreshCustomTriggers();
          await refreshPosts();
        }}
      />

      <AlphaStatusModal
        open={alphaModalOpen}
        lang={lang}
        onClose={() => setAlphaModalOpen(false)}
        onOpenChangelog={() => navigate('/changelog')}
        onReportBug={handleReportAbuse}
      />

      <PWAInstallModal
        open={installModalOpen}
        lang={lang}
        platform={pwaPlatform}
        canNativeInstall={canNativeInstall}
        onClose={() => setInstallModalOpen(false)}
        onTriggerNativeInstall={async () => {
          await triggerInstall();
        }}
      />

      <OfflineNotice lang={lang} />

      <MobileBottomNav lang={lang} route={route} onNavigate={navigate} />
    </div>
  );
}
