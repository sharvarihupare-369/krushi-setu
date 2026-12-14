import {defineConfig} from '@playwright/test'
export default defineConfig({testMatch:'**/*.e2e.ts',timeout:75000,use:{baseURL:process.env.ORIGIN},workers:1})
