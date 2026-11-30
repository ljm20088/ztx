import { createApp } from 'vue'
import { createPinia } from 'pinia'
import App from './App.vue'
import { router } from './router'
import { reportUnexpectedError } from './feedback'
import '@ztx/design-tokens/theme.css'
import './styles.css'
const app = createApp(App)
app.use(createPinia())
app.use(router)
app.config.errorHandler = (error, instance, info) => { reportUnexpectedError(error, '页面运行异常'); console.error('Vue error context:', info, instance) }
window.addEventListener('unhandledrejection', event => reportUnexpectedError(event.reason, '异步操作异常'))
app.mount('#app')