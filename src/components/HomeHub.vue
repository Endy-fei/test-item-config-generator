<template>
  <div class="home-hub page-shell">
    <header class="hub-head">
      <h2>{{ user.name }}的工作台</h2>
      <p>
        {{ user.isAdmin
          ? '签发许可证、管理现场配置，并维护方案、仓库、白名单、密钥和账号。'
          : '签发许可证、按机器码提交现场配置，并下载已发布的软件和检测方案。' }}
      </p>
    </header>

    <section class="task-block">
      <h3>日常工作</h3>
      <div class="task-list">
        <button
          v-for="card in issueCards"
          :key="card.id"
          type="button"
          class="task-row"
          @click="emit('navigate', card.id)"
        >
          <span>
            <strong>{{ card.title }}</strong>
            <em>{{ card.description }}</em>
          </span>
          <el-icon><component :is="card.icon" /></el-icon>
        </button>
      </div>
    </section>

    <section v-if="user.isAdmin" class="task-block">
      <h3>系统管理</h3>
      <div class="task-list">
        <button
          v-for="card in adminCards"
          :key="card.id"
          type="button"
          class="task-row"
          @click="emit('navigate', card.id)"
        >
          <span>
            <strong>{{ card.title }}</strong>
            <em>{{ card.description }}</em>
          </span>
          <el-icon><component :is="card.icon" /></el-icon>
        </button>
      </div>
    </section>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { Clock, Document, DocumentAdd, Download, Files, Folder, FolderOpened, Key, Link, Lock, Upload, User } from '@element-plus/icons-vue'
import type { User as UserType } from '@/types'

export type HubViewId =
  | 'license-issue'
  | 'license-history'
  | 'site-config'
  | 'admin-keys'
  | 'admin-auth-items'
  | 'admin-users'
  | 'admin-git'
  | 'admin-whitelist'
  | 'software-downloads'
  | 'scheme-downloads'
  | 'admin-software'
  | 'admin-schemes'

const props = defineProps<{ user: UserType }>()

const emit = defineEmits<{
  navigate: [view: HubViewId]
}>()

const issueCards = computed(() => [
  {
    id: 'license-issue' as const,
    title: '签发许可证',
    description: '扫码或填写机器码签发使用期限和测试项。同一单位、同一版本可一次签多台',
    icon: Document
  },
  {
    id: 'license-history' as const,
    title: '签发历史',
    description: props.user.isAdmin ? '查看全部已签发的许可证记录' : '查看您本人签发的许可证记录',
    icon: Clock
  },
  {
    id: 'software-downloads' as const,
    title: '软件下载',
    description: '下载管理员上传的安装包和更新说明',
    icon: Download
  },
  {
    id: 'scheme-downloads' as const,
    title: '方案下载',
    description: '下载管理员上传的检测方案',
    icon: Folder
  },
  {
    id: 'site-config' as const,
    title: '现场配置',
    description: '按机器码读取、修改和下载配置，查看记录并回退',
    icon: FolderOpened
  }
])

const adminCards = [
  {
    id: 'admin-software' as const,
    title: '发布软件',
    description: '上传安装包、版本和更新说明',
    icon: DocumentAdd
  },
  {
    id: 'admin-schemes' as const,
    title: '方案库',
    description: '上传已有检测方案，供登录用户下载',
    icon: Upload
  },
  {
    id: 'admin-keys' as const,
    title: '版本私钥',
    description: '管理各版本 RSA 密钥对',
    icon: Key
  },
  {
    id: 'admin-auth-items' as const,
    title: '可授权测试项',
    description: '维护默认可授权的测试项列表',
    icon: Lock
  },
  {
    id: 'admin-users' as const,
    title: '用户管理',
    description: '管理登录账号与权限',
    icon: User
  },
  {
    id: 'admin-git' as const,
    title: 'Git 仓库',
    description: '配置仓库地址、分支和认证信息',
    icon: Link
  },
  {
    id: 'admin-whitelist' as const,
    title: '配置白名单',
    description: '决定哪些现场文件可以进入仓库',
    icon: Files
  }
]
</script>

<style scoped>
.hub-head h2 {
  margin: 8px 0 8px;
  font-size: 28px;
  font-weight: 700;
}

.hub-head p {
  margin: 0;
  max-width: 62ch;
  color: var(--ink-soft);
  line-height: 1.7;
}

.task-block {
  margin-top: 28px;
}

.task-block h3 {
  margin: 0 0 8px;
  font-size: 14px;
  font-weight: 700;
}

.task-list {
  border-top: 1px solid var(--line);
}

.task-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  width: 100%;
  padding: 14px 4px;
  border: 0;
  border-bottom: 1px solid var(--line);
  background: transparent;
  color: var(--ink);
  text-align: left;
  cursor: pointer;
}

.task-row span {
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
}

.task-row strong {
  font-size: 16px;
}

.task-row em {
  color: var(--ink-soft);
  font-style: normal;
  font-size: 13px;
  line-height: 1.5;
}

.task-row:hover {
  background: var(--accent-soft);
}

@media (max-width: 640px) {
  .hub-head h2 {
    font-size: 22px;
  }
}
</style>
