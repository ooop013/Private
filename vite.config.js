import process from "node:process";
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// https://vite.dev/config/
export default defineConfig({
  // GitHub Pages 처럼 하위 경로에 올릴 때는 VITE_BASE=/Private/ 처럼 지정한다.
  base: process.env.VITE_BASE || '/',
  plugins: [react()],
})
