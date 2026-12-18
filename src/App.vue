<template>
  <el-config-provider :locale="zhCn">
  <LoginView v-if="!currentUser" @login-success="onLoginSuccess" />
  <div v-else class="app-shell" :class="{ 'is-mobile': isMobile }">
    <aside class="rail" aria-label="功能导航">
      <div class="rail-brand">
        <span class="brand-mark" aria-hidden="true" />
        <div>
          <strong>在线注册机</strong>
          <p>{{ currentUser.name }}</p>
        </div>
      </div>
      <nav class="rail-nav">
        <p class="nav-label">工作</p>
        <button
          v-for="item in issueNav"
          :key="item.id"
          type="button"
          :class="{ active: currentView === item.id }"
          @click="go(item.id)"
        >
          <el-icon><component :is="item.icon" /></el-icon>
          {{ item.title }}
        </button>
        <template v-if="currentUser.isAdmin">
          <p class="nav-label">管理</p>
          <button
            v-for="item in adminNav"
            :key="item.id"
            type="button"
            :class="{ active: currentView === item.id }"
            @click="go(item.id)"
          >
            <el-icon><component :is="item.icon" /></el-icon>
            {{ item.title }}
          </button>
        </template>
      </nav>
    </aside>

    <div class="workspace">
    <header class="app-header">
      <div class="header-left">
        <button
          v-if="isMobile"
          class="ghost-btn"
          type="button"
          aria-label="打开菜单"
          @click="drawerVisible = true"
        >
          <el-icon :size="22"><Menu /></el-icon>
        </button>
        <div class="brand">
          <div class="brand-text">
            <h1>{{ viewTitle }}</h1>
          </div>
        </div>
      </div>

      <div class="header-right">
        <span v-if="currentUser.isAdmin" class="role-pill">管理员</span>
        <el-dropdown trigger="click" @command="handleUserCommand">
          <button class="user-chip" type="button">
            <span class="user-avatar">{{ avatarText }}</span>
            <span class="user-meta">
              <span class="user-name">{{ currentUser.name }}</span>
              <span class="user-id">{{ currentUser.employeeId }}</span>
            </span>
            <el-icon class="user-caret"><ArrowDown /></el-icon>
          </button>
          <template #dropdown>
            <el-dropdown-menu>
              <el-dropdown-item command="hub">返回首页</el-dropdown-item>
              <el-dropdown-item command="licenseIssue" divided>签发许可证</el-dropdown-item>
              <el-dropdown-item command="licenseHistory">签发历史</el-dropdown-item>
              <el-dropdown-item command="softwareDownloads">软件下载</el-dropdown-item>
              <el-dropdown-item command="schemeDownloads">方案下载</el-dropdown-item>
              <el-dropdown-item command="siteConfig">现场配置</el-dropdown-item>
              <template v-if="currentUser.isAdmin">
                <el-dropdown-item command="adminSoftware" divided>发布软件</el-dropdown-item>
                <el-dropdown-item command="adminSchemes">方案库</el-dropdown-item>
                <el-dropdown-item command="adminKeys">版本私钥</el-dropdown-item>
                <el-dropdown-item command="adminAuthItems">可授权测试项</el-dropdown-item>
                <el-dropdown-item command="adminGit">Git 仓库</el-dropdown-item>
                <el-dropdown-item command="adminWhitelist">配置白名单</el-dropdown-item>
                <el-dropdown-item command="adminUsers">用户管理</el-dropdown-item>
              </template>
              <el-dropdown-item command="changePassword" divided>修改密码</el-dropdown-item>
              <el-dropdown-item command="logout">退出登录</el-dropdown-item>
            </el-dropdown-menu>
          </template>
        </el-dropdown>
      </div>
    </header>

    <el-drawer
      v-model="drawerVisible"
      direction="ltr"
      size="300px"
      append-to-body
      :with-header="false"
      class="nav-drawer"
    >
      <div class="drawer-inner">
        <div class="drawer-brand">
          <span class="brand-mark" aria-hidden="true" />
          <div>
            <strong>在线注册机</strong>
            <p>{{ currentUser.name }} · {{ currentUser.isAdmin ? '管理员' : '签发员' }}</p>
          </div>
        </div>
        <nav class="drawer-nav">
          <p class="nav-label">日常签发</p>
          <button
            v-for="item in issueNav"
            :key="item.id"
            type="button"
            :class="{ active: currentView === item.id }"
            @click="go(item.id)"
          >
            <el-icon><component :is="item.icon" /></el-icon>
            {{ item.title }}
          </button>
          <template v-if="currentUser.isAdmin">
            <p class="nav-label">管理</p>
            <button
              v-for="item in adminNav"
              :key="item.id"
              type="button"
              :class="{ active: currentView === item.id }"
              @click="go(item.id)"
            >
              <el-icon><component :is="item.icon" /></el-icon>
              {{ item.title }}
            </button>
          </template>
          <p class="nav-label">账户</p>
          <button type="button" @click="openPasswordFromDrawer">
            <el-icon><Lock /></el-icon>
            修改密码
          </button>
          <button type="button" @click="handleUserCommand('logout')">
            <el-icon><User /></el-icon>
            退出登录
          </button>
        </nav>
      </div>
    </el-drawer>

    <main class="app-main">
      <HomeHub
        v-if="currentView === 'hub'"
        :user="currentUser"
        @navigate="onHubNavigate"
      />
      <TestItemLicenseForm v-else-if="currentView === 'license-issue'" :user-id="currentUser.id" />
      <LicenseHistory
        v-else-if="currentView === 'license-history'"
        :user-id="currentUser.id"
        :is-admin="!!currentUser.isAdmin"
      />
      <LicenseKeyManagement v-else-if="currentView === 'admin-keys'" :admin-id="currentUser.id" />
      <DefaultTestItemManagement v-else-if="currentView === 'admin-auth-items'" :admin-id="currentUser.id" />
      <UserManagement v-else-if="currentView === 'admin-users'" :admin-id="currentUser.id" />
      <SoftwareDownloads v-else-if="currentView === 'software-downloads'" :user-id="currentUser.id" />
      <SchemeDownloads v-else-if="currentView === 'scheme-downloads'" :user-id="currentUser.id" />
      <SoftwarePublish v-else-if="currentView === 'admin-software'" :admin-id="currentUser.id" />
      <SchemeLibrary v-else-if="currentView === 'admin-schemes'" :admin-id="currentUser.id" />
      <SiteConfigManagement v-else-if="currentView === 'site-config'" :user-id="currentUser.id" />
      <GitRepoSettings v-else-if="currentView === 'admin-git'" :admin-id="currentUser.id" />
      <ConfigWhitelistManagement v-else-if="currentView === 'admin-whitelist'" :admin-id="currentUser.id" />
    </main>

    <nav v-if="isMobile" class="tabbar" aria-label="主导航">
      <button type="button" :class="{ active: currentView === 'hub' }" @click="go('hub')">
        <el-icon><HomeFilled /></el-icon>
        <span>首页</span>
      </button>
      <button type="button" :class="{ active: currentView === 'license-issue' }" @click="go('license-issue')">
        <el-icon><Document /></el-icon>
        <span>签发</span>
      </button>
      <button type="button" :class="{ active: currentView === 'software-downloads' }" @click="go('software-downloads')">
        <el-icon><Download /></el-icon>
        <span>软件</span>
      </button>
      <button type="button" :class="{ active: currentView === 'scheme-downloads' }" @click="go('scheme-downloads')">
        <el-icon><Folder /></el-icon>
        <span>方案</span>
      </button>
      <button type="button" :class="{ active: currentView === 'site-config' }" @click="go('site-config')">
        <el-icon><FolderOpened /></el-icon>
        <span>配置</span>
      </button>
    </nav>
    </div>

    <ChangePasswordDialog
      ref="changePwDialogRef"
      :user-id="currentUser.id"
    />
  </div>
  </el-config-provider>
</template>

<script setup lang="ts">
import { computed, defineAsyncComponent, onMounted, onUnmounted, ref } from 'vue'
import zhCn from 'element-plus/es/locale/lang/zh-cn'
import {
  ArrowDown,
  Clock,
  Document,
  DocumentAdd,
  Download,
  Files,
  Folder,
  FolderOpened,
  HomeFilled,
  Key,
  Link,
  Lock,
  Menu,
  Upload,
  User
} from '@element-plus/icons-vue'
import LoginView from '@/components/LoginView.vue'
import ChangePasswordDialog from '@/components/ChangePasswordDialog.vue'
import type { HubViewId } from '@/components/HomeHub.vue'
import type { User as UserType } from '@/types'

const HomeHub = defineAsyncComponent(() => import('@/components/HomeHub.vue'))
const UserManagement = defineAsyncComponent(() => import('@/components/UserManagement.vue'))
const TestItemLicenseForm = defineAsyncComponent(() => import('@/components/TestItemLicenseForm.vue'))
const LicenseHistory = defineAsyncComponent(() => import('@/components/LicenseHistory.vue'))
const LicenseKeyManagement = defineAsyncComponent(() => import('@/components/LicenseKeyManagement.vue'))
const DefaultTestItemManagement = defineAsyncComponent(() => import('@/components/DefaultTestItemManagement.vue'))
const SoftwareDownloads = defineAsyncComponent(() => import('@/components/SoftwareDownloads.vue'))
const SoftwarePublish = defineAsyncComponent(() => import('@/components/SoftwarePublish.vue'))
const SchemeDownloads = defineAsyncComponent(() => import('@/components/SchemeDownloads.vue'))
const SchemeLibrary = defineAsyncComponent(() => import('@/components/SchemeLibrary.vue'))
const SiteConfigManagement = defineAsyncComponent(() => import('@/components/SiteConfigManagement.vue'))
const GitRepoSettings = defineAsyncComponent(() => import('@/components/GitRepoSettings.vue'))
const ConfigWhitelistManagement = defineAsyncComponent(() => import('@/components/ConfigWhitelistManagement.vue'))

type AppView =
  | 'hub'
  | 'license-issue'
  | 'license-history'
  | 'admin-keys'
  | 'admin-auth-items'
  | 'admin-users'
  | 'software-downloads'
  | 'scheme-downloads'
  | 'admin-software'
  | 'admin-schemes'
  | 'site-config'
  | 'admin-git'
  | 'admin-whitelist'

const STORAGE_KEY = 'currentUser'
const MOBILE_QUERY = '(max-width: 768px)'

const currentUser = ref<UserType | null>(null)
const currentView = ref<AppView>('hub')
const changePwDialogRef = ref<InstanceType<typeof ChangePasswordDialog>>()
const isMobile = ref(false)
const drawerVisible = ref(false)

const issueNav = [
  { id: 'hub' as const, title: '工作台', icon: HomeFilled },
  { id: 'license-issue' as const, title: '签发许可证', icon: Document },
  { id: 'license-history' as const, title: '签发历史', icon: Clock },
  { id: 'software-downloads' as const, title: '软件下载', icon: Download },
  { id: 'scheme-downloads' as const, title: '方案下载', icon: Folder },
  { id: 'site-config' as const, title: '现场配置', icon: FolderOpened }
]

const adminNav = [
  { id: 'admin-software' as const, title: '发布软件', icon: DocumentAdd },
  { id: 'admin-schemes' as const, title: '方案库', icon: Upload },
  { id: 'admin-keys' as const, title: '版本私钥', icon: Key },
  { id: 'admin-auth-items' as const, title: '可授权测试项', icon: Lock },
  { id: 'admin-users' as const, title: '用户管理', icon: User },
  { id: 'admin-git' as const, title: 'Git 仓库', icon: Link },
  { id: 'admin-whitelist' as const, title: '配置白名单', icon: Files }
]

const avatarText = computed(() => {
  const name = currentUser.value?.name || ''
  return name.slice(0, 1) || '用'
})

const viewTitle = computed(() => {
  switch (currentView.value) {
    case 'hub': return '工作台'
    case 'admin-keys': return '版本私钥'
    case 'admin-auth-items': return '可授权测试项'
    case 'admin-users': return '用户管理'
    case 'admin-software': return '发布软件'
    case 'admin-schemes': return '方案库'
    case 'software-downloads': return '软件下载'
    case 'scheme-downloads': return '方案下载'
    case 'license-issue': return '签发许可证'
    case 'license-history': return '签发历史'
    case 'site-config': return '现场配置'
    case 'admin-git': return 'Git 仓库'
    case 'admin-whitelist': return '配置白名单'
    default: return '在线注册机'
  }
})

let media: MediaQueryList | null = null

function syncMobile() {
  isMobile.value = media?.matches ?? window.innerWidth <= 768
}

onMounted(() => {
  media = window.matchMedia(MOBILE_QUERY)
  syncMobile()
  media.addEventListener('change', syncMobile)

  const saved = sessionStorage.getItem(STORAGE_KEY)
  if (saved) {
    try {
      currentUser.value = JSON.parse(saved)
    } catch {
      sessionStorage.removeItem(STORAGE_KEY)
    }
  }
})

onUnmounted(() => {
  media?.removeEventListener('change', syncMobile)
})

function onLoginSuccess(user: UserType) {
  currentUser.value = user
  sessionStorage.setItem(STORAGE_KEY, JSON.stringify(user))
  currentView.value = 'hub'
}

function onHubNavigate(view: HubViewId) {
  currentView.value = view
}

function go(view: AppView) {
  currentView.value = view
  drawerVisible.value = false
}

function openPasswordFromDrawer() {
  drawerVisible.value = false
  changePwDialogRef.value?.open()
}

function handleUserCommand(command: string) {
  switch (command) {
    case 'logout':
      drawerVisible.value = false
      currentUser.value = null
      currentView.value = 'hub'
      sessionStorage.removeItem(STORAGE_KEY)
      break
    case 'changePassword':
      changePwDialogRef.value?.open()
      break
    case 'hub':
      currentView.value = 'hub'
      break
    case 'adminKeys':
      currentView.value = 'admin-keys'
      break
    case 'adminAuthItems':
      currentView.value = 'admin-auth-items'
      break
    case 'adminUsers':
      currentView.value = 'admin-users'
      break
    case 'licenseIssue':
      currentView.value = 'license-issue'
      break
    case 'licenseHistory':
      currentView.value = 'license-history'
      break
    case 'softwareDownloads':
      currentView.value = 'software-downloads'
      break
    case 'schemeDownloads':
      currentView.value = 'scheme-downloads'
      break
    case 'adminSoftware':
      currentView.value = 'admin-software'
      break
    case 'adminSchemes':
      currentView.value = 'admin-schemes'
      break
    case 'siteConfig':
      currentView.value = 'site-config'
      break
    case 'adminGit':
      currentView.value = 'admin-git'
      break
    case 'adminWhitelist':
      currentView.value = 'admin-whitelist'
      break
  }
}
</script>

<style scoped>
.app-shell {
  display: flex;
  min-height: 100dvh;
  max-width: 100%;
  background: var(--paper);
}

.rail {
  position: sticky;
  top: 0;
  display: flex;
  flex-direction: column;
  width: var(--rail-w);
  height: 100dvh;
  flex-shrink: 0;
  padding: 22px 14px 16px;
  color: #e7edf2;
  background: var(--rail);
}

.rail-brand {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 0 8px 18px;
}

.rail-brand strong {
  display: block;
  font-size: 16px;
  font-weight: 700;
}

.rail-brand p {
  margin: 4px 0 0;
  color: #b7c3d0;
  font-size: 12px;
}

.brand-mark {
  width: 12px;
  height: 28px;
  flex-shrink: 0;
  background: var(--accent);
}

.rail-nav {
  display: flex;
  flex-direction: column;
  gap: 2px;
  overflow: auto;
}

.nav-label {
  margin: 16px 8px 6px;
  color: #8ea0b3;
  font-size: 12px;
}

.rail-nav button {
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
  padding: 9px 10px;
  border: 0;
  border-radius: 8px;
  background: transparent;
  color: #e7edf2;
  text-align: left;
  cursor: pointer;
}

.rail-nav button.active,
.rail-nav button:hover {
  background: rgba(255, 255, 255, 0.08);
}

.rail-nav button.active {
  background: var(--accent);
}

.workspace {
  display: flex;
  flex-direction: column;
  flex: 1;
  min-width: 0;
  min-height: 100dvh;
}

.app-header {
  position: sticky;
  top: 0;
  z-index: 20;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  min-height: var(--header-h);
  padding: 8px 22px;
  color: var(--ink);
  background: var(--panel);
  border-bottom: 1px solid var(--line);
}

.header-left,
.header-right {
  display: flex;
  align-items: center;
  min-width: 0;
  gap: 10px;
}

.header-left {
  flex: 1;
}

.ghost-btn {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  border: 0;
  background: transparent;
  color: inherit;
  cursor: pointer;
  padding: 6px;
  border-radius: 8px;
}

.ghost-btn:hover {
  background: var(--paper);
}

.brand {
  min-width: 0;
}

.app-header h1 {
  margin: 0;
  font-size: 18px;
  font-weight: 700;
  line-height: 1.2;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.role-pill {
  padding: 2px 8px;
  border-radius: 999px;
  font-size: 12px;
  color: var(--accent-ink);
  background: var(--accent-soft);
}

.user-chip {
  display: flex;
  align-items: center;
  gap: 8px;
  max-width: 220px;
  padding: 4px 8px 4px 4px;
  border: 1px solid var(--line);
  border-radius: 999px;
  background: var(--panel);
  color: inherit;
  cursor: pointer;
}

.user-avatar {
  width: 28px;
  height: 28px;
  border-radius: 50%;
  display: grid;
  place-items: center;
  background: var(--rail);
  color: #f5f8fa;
  font-size: 13px;
  font-weight: 700;
}

.user-meta {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  min-width: 0;
  line-height: 1.2;
}

.user-name {
  font-size: 13px;
  white-space: nowrap;
}

.user-id {
  font-size: 11px;
  color: var(--ink-soft);
}

.user-caret {
  font-size: 12px;
  opacity: 0.7;
}

.app-main {
  flex: 1;
  min-width: 0;
  min-height: 0;
  max-width: 100%;
  animation: settle 0.45s cubic-bezier(0.16, 1, 0.3, 1);
}

@keyframes settle {
  from {
    opacity: 0.4;
    filter: blur(8px);
  }
  to {
    opacity: 1;
    filter: blur(0);
  }
}

.drawer-inner {
  padding: 22px 16px 16px;
}

.drawer-brand {
  display: flex;
  gap: 12px;
  align-items: center;
  margin-bottom: 22px;
}

.drawer-brand strong {
  display: block;
}

.drawer-brand p {
  margin: 4px 0 0;
  color: var(--ink-soft);
  font-size: 12px;
}

.drawer-nav {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.drawer-nav button {
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
  padding: 10px 12px;
  border: 0;
  border-radius: 8px;
  background: transparent;
  color: var(--ink);
  text-align: left;
  cursor: pointer;
}

.drawer-nav button.active,
.drawer-nav button:hover {
  background: var(--accent-soft);
}

.tabbar {
  position: sticky;
  bottom: 0;
  z-index: 20;
  display: none;
  grid-template-columns: repeat(5, 1fr);
  min-height: calc(var(--tabbar-h) + env(safe-area-inset-bottom));
  padding-bottom: env(safe-area-inset-bottom);
  background: var(--panel);
  border-top: 1px solid var(--line);
}

.tabbar button {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 2px;
  min-width: 0;
  border: 0;
  background: transparent;
  color: var(--ink-soft);
  font-size: 11px;
  cursor: pointer;
}

.tabbar button.active {
  color: var(--accent);
}

@media (max-width: 768px) {
  .rail {
    display: none;
  }

  .tabbar {
    display: grid;
  }

  .app-header {
    padding: 6px 12px;
  }

  .role-pill,
  .user-meta,
  .user-caret {
    display: none;
  }

  .user-chip {
    padding: 0;
    border: 0;
    background: transparent;
    max-width: none;
  }
}

@media (prefers-reduced-motion: reduce) {
  .app-main {
    animation: none;
  }
}
</style>
