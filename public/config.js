// Supabase 配置：把下面两个占位符换成你自己项目的真实值即可上线。
// 在 Supabase 控制台 Settings → API 里复制：
//   SUPABASE_URL      = Project URL（形如 https://xxxx.supabase.co）
//   SUPABASE_ANON_KEY = anon / publishable key（公开密钥，可以放在网页里）
// 千万不要把 service_role key 或数据库密码写进这里。
export const SUPABASE_URL = 'https://whofcegtlxoaqoronudi.supabase.co';
export const SUPABASE_ANON_KEY = 'sb_publishable_aFRHpSkdmQwYAlkIdkW87Q_T4N4Bi3y';

export const isConfigured = () =>
  !SUPABASE_URL.includes('YOUR-PROJECT-REF') && !SUPABASE_ANON_KEY.includes('YOUR-');
