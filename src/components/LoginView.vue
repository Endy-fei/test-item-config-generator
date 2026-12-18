<template>
  <div class="login-container">
    <section class="login-aside">
      <span class="brand-mark" aria-hidden="true" />
      <h1>在线注册机</h1>
      <p>签发软件许可证，发布安装包和检测方案，并接收现场配置。</p>
    </section>
    <section class="login-panel">
      <h2>登录</h2>
      <el-form
        ref="formRef"
        class="login-form"
        :model="form"
        :rules="rules"
        label-position="top"
        @submit.prevent="handleLogin"
      >
        <el-form-item label="登录ID / 工号" prop="userId">
          <el-input
            v-model="form.userId"
            placeholder="请输入登录ID或工号"
            autocomplete="username"
          />
        </el-form-item>
        <el-form-item label="密码" prop="password">
          <el-input
            v-model="form.password"
            type="password"
            placeholder="请输入密码"
            show-password
            autocomplete="current-password"
          />
        </el-form-item>
        <el-form-item>
          <el-button
            type="primary"
            native-type="submit"
            :loading="logging"
            class="login-btn"
          >
            进入工作台
          </el-button>
        </el-form-item>
      </el-form>
    </section>
  </div>
</template>

<script setup lang="ts">
import { ref, reactive } from 'vue'
import { ElMessage } from 'element-plus'
import type { FormInstance, FormRules } from 'element-plus'
import { login } from '@/api/auth'
import type { User } from '@/types'

const emit = defineEmits<{
  (e: 'login-success', user: User): void
}>()

const formRef = ref<FormInstance>()
const logging = ref(false)

const form = reactive({
  userId: '',
  password: ''
})

const rules: FormRules = {
  userId: [{ required: true, message: '请输入登录ID或工号', trigger: 'blur' }],
  password: [{ required: true, message: '请输入密码', trigger: 'blur' }]
}

async function handleLogin() {
  if (logging.value) return
  logging.value = true

  const valid = await formRef.value?.validate().catch(() => false)
  if (!valid) {
    logging.value = false
    return
  }

  try {
    const user = await login(form.userId.trim(), form.password)
    ElMessage.success(`欢迎，${user.name}`)
    emit('login-success', user)
  } catch (err: any) {
    ElMessage.error(err.message || '登录失败')
  } finally {
    logging.value = false
  }
}
</script>

<style scoped>
.login-container {
  display: grid;
  grid-template-columns: minmax(280px, 42%) 1fr;
  min-height: 100dvh;
}

.login-aside {
  display: flex;
  flex-direction: column;
  justify-content: flex-start;
  gap: 16px;
  padding: 64px 48px;
  color: #e7edf2;
  background: var(--rail);
}

.brand-mark {
  width: 12px;
  height: 36px;
  background: var(--accent);
}

.login-aside h1 {
  margin: 0;
  font-size: 40px;
  font-weight: 700;
  line-height: 1.15;
}

.login-aside p {
  margin: 0;
  max-width: 28ch;
  color: #b7c3d0;
  line-height: 1.7;
}

.login-panel {
  display: flex;
  flex-direction: column;
  justify-content: center;
  width: min(420px, 100%);
  margin: 0 auto;
  padding: 48px 24px;
}

.login-panel h2 {
  margin: 0 0 20px;
  font-size: 24px;
}

.login-btn {
  width: 100%;
  height: 42px;
}

@media (max-width: 800px) {
  .login-container {
    grid-template-columns: 1fr;
  }

  .login-aside {
    min-height: 220px;
    padding: 28px 20px;
  }

  .login-aside h1 {
    font-size: 32px;
  }
}
</style>
