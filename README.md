# 报餐

供 17 名员工使用。花山饭堂、狮岭饭堂任选其一，各自统计、各自结算。网页在 GitHub Pages 上运行，账号及报餐数据保存在受权限控制的 Supabase 数据库，数据不会写回 GitHub。

## 使用规则

- 每人每天最多一餐。改选饭堂会替换原记录，不会在两边各算一餐；取消后不计餐数。
- 按北京时间处理日期，今天至未来 90 天可报餐、改餐和取消；过往日期锁定。当前没有上午截止时间、节假日限制或早中晚餐分类。若饭堂需要提前备餐，请在正式启用前确定截止时间。
- 普通员工只能查看和修改自己的报餐；管理员能查看全体员工的月度统计。两间饭堂各有 CSV 明细（Excel 可打开），可输入不同的单价计算各自金额；单价只用于本次试算，不保存。结算依据是**报餐记录**，不是打卡或实际就餐人数。
- 当月报表包括已报的未来日期，建议次月导出上月的最终账单。分别把对应饭堂的文件交给结算人；不要把明细上传到仓库或发到公开群。

## 一、准备共享数据库

先确认单位允许将员工姓名、账号邮箱和报餐数据存放在所选云服务，且办公网络及员工手机可以访问 GitHub Pages 和 Supabase。GitHub Pages 的网页本身公开可访问，登录只限制数据访问，不会隐藏网页标题和页面内容。如果需要内网使用或网络访问不稳定，应改选单位批准的托管方案。

1. 在 [Supabase](https://supabase.com/dashboard) 建立一个独立项目。打开 **SQL Editor → New query**，粘贴并运行 [supabase/setup.sql](supabase/setup.sql)。脚本只需要成功运行一次。
2. 在 **Authentication** 设置中关闭 **Allow new users to sign up**。从 **Authentication → Users → Add user → Create new user** 给员工开通邮箱账号，设置每人不同的强初始密码，并按后台提示确认邮箱。私下向员工发放各自账号和初始密码，提醒首次登录后在「账号设置」修改密码。不要发送邮箱账号表或密码表到 GitHub。
3. 在 Users 页面复制每个员工的 UUID。回到 **SQL Editor**，按下例为每位员工登记显示姓名（只在 Supabase 内执行，切勿保存到 GitHub）。例子中的 UUID 和姓名必须替换；每人一行。将负责结算的账号设为 `true`，其余设为 `false`。

   ```sql
   insert into public.meal_profiles (user_id, display_name, is_admin) values
     ('00000000-0000-4000-8000-000000000001', '管理员示例', true),
     ('00000000-0000-4000-8000-000000000002', '员工示例', false);
   ```

   员工离职时，停用相应的资料（将 `is_active` 改为 `false`），保留历史报餐以供对账。后台设置新密码或停用账号前，先核对 UUID。
4. 在 Supabase 项目 **Connect / API Keys** 查找 **Project URL**（`https://<项目编号>.supabase.co`）和 **Publishable key**（`sb_publishable_` 开头）。这个公钥供浏览器访问，权限由数据库控制。**不要使用 `sb_secret_`、`service_role`、数据库密码或访问令牌。**

## 二、发布到 GitHub Pages

1. 用单位管理的 GitHub 账号新建仓库（例如 `meal-booking`）。如果需要使用公开仓库，先确认可以公开源代码和网页标题；有支持私有仓库 Pages 的方案时，也要单独核对发布后网页的访问范围。
2. 只上传本项目的源文件（不要上传外层工作区、`node_modules`、`dist`、本地配置、账号名单或导出文件）。保留根目录的 `package.json`、`package-lock.json`、`index.html`、`src/`、`test/`、`supabase/`、`playwright.config.js`、`README.md`、`.gitignore` 和 [部署工作流](.github/workflows/pages.yml) 的目录结构。如用 GitHub 网页上传，确认工作流实际位于 `.github/workflows/pages.yml`；找不到时用 **Add file → Create new file** 按完整路径创建，并粘贴工作流内容。
3. 打开仓库 **Settings → Secrets and variables → Actions → Variables**，新增两条 **Repository variables**：

   | 变量 | 值 |
   |---|---|
   | `VITE_SUPABASE_URL` | Supabase Project URL |
   | `VITE_SUPABASE_PUBLISHABLE_KEY` | Supabase Publishable key |

4. 打开 **Settings → Pages**，把 **Source** 设为 **GitHub Actions**。仓库默认分支使用 `main`。首次发布可到 **Actions → Deploy meal booking to GitHub Pages → Run workflow** 手动触发；以后推送到 `main` 会自动构建发布。成功后在 **Settings → Pages** 查看访问网址。
5. 先让一名管理员和一名普通员工用不同手机试用：员工报花山、改狮岭，管理员刷新后应看到花山减一、狮岭加一；员工取消后，两张表都不应保留该笔。确认手机能访问、权限正确、饭堂认可默认规则后，再给 17 名员工发链接。

## 本地运行与排查

需要 Node.js 22.12+。打开终端进入本项目目录：

```powershell
npm ci
Copy-Item .env.example .env.local
# 在编辑器里填写 .env.local 的项目 URL 和公开密钥，再启动：
npm run dev
```

没有配置数据库时，网页会显示「暂未开放报餐」，不会把报餐存成仅本机可见的数据。登录成功但提示未开通，检查该用户的 UUID 是否已写入 `meal_profiles` 且 `is_active` 为 `true`。部署成功后修改公钥或 URL，需要重新运行 GitHub Actions。

`npm test` 会执行日期、试算、CSV、报餐规则和 PostgreSQL 权限测试（使用本地数据库，不连接真实 Supabase）。`npm run build` 生成静态网页。浏览器测试用模拟 API：装有 Edge 的 Windows 可执行 `$env:PLAYWRIGHT_CHANNEL='msedge'; npm run test:browser`；其他平台可先用 `npx playwright install chromium`，再执行 `npm run test:browser`。
