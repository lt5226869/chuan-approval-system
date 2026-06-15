const express = require('express');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const { Pool } = require('pg');
const path = require('path');
const fs = require('fs');
const multer = require('multer');
const { createClient } = require('@supabase/supabase-js');

const app = express();
const PORT = process.env.PORT || 3000;
const JWT_SECRET = process.env.JWT_SECRET || 'chuan-approval-secret-key-2026';
const ADMIN_PHONE = '18618330399';
const DATABASE_URL = process.env.DATABASE_URL;
const SUPABASE_URL = process.env.SUPABASE_URL || '';
const SUPABASE_SERVICE_KEY = process.env.SUPABASE_SERVICE_KEY || '';

// ── 数据库初始化 ──────────────────────────────────
if (!DATABASE_URL) {
  console.error('❌ DATABASE_URL 环境变量未设置！请在 Zeabur 中配置 Supabase 连接字符串。');
  console.error('   格式: postgresql://postgres:[PASSWORD]@[HOST]:5432/postgres');
  process.exit(1);
}

const pool = new Pool({
  connectionString: DATABASE_URL,
  ssl: { rejectUnauthorized: false },
  max: 5,
  idleTimeoutMillis: 30000,
});

async function initDB() {
  const client = await pool.connect();
  try {
    await client.query(`
      CREATE TABLE IF NOT EXISTS users (
        id SERIAL PRIMARY KEY,
        phone TEXT UNIQUE NOT NULL,
        password TEXT NOT NULL,
        name TEXT NOT NULL,
        role TEXT DEFAULT 'initiator' CHECK(role IN ('initiator','approver','admin')),
        status TEXT DEFAULT 'pending' CHECK(status IN ('pending','approved','rejected')),
        created_at TIMESTAMP DEFAULT NOW(),
        updated_at TIMESTAMP DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS projects (
        id SERIAL PRIMARY KEY,
        name TEXT NOT NULL,
        description TEXT DEFAULT '',
        amount REAL DEFAULT 0,
        amount_cn TEXT DEFAULT '',
        category TEXT DEFAULT '其他',
        ota_revenue REAL DEFAULT 0,
        applicant_phone TEXT NOT NULL,
        applicant_name TEXT NOT NULL,
        status TEXT DEFAULT 'draft' CHECK(status IN ('draft','submitted','approved','rejected','revising','in_loan','completed')),
        reject_reason TEXT DEFAULT '',
        reject_date TEXT DEFAULT '',
        files TEXT DEFAULT '[]',
        timeline TEXT DEFAULT '[]',
        voucher_images TEXT DEFAULT '[]',
        created_at TIMESTAMP DEFAULT NOW(),
        updated_at TIMESTAMP DEFAULT NOW()
      );
    `);

    // 种子管理员
    const adminCheck = await client.query('SELECT id FROM users WHERE phone = $1', [ADMIN_PHONE]);
    if (adminCheck.rows.length === 0) {
      const hash = bcrypt.hashSync('admin123', 10);
      await client.query(
        'INSERT INTO users (phone, password, name, role, status) VALUES ($1, $2, $3, $4, $5)',
        [ADMIN_PHONE, hash, '管理员', 'admin', 'approved']
      );
      console.log('✅ 管理员已创建: ' + ADMIN_PHONE + ' / admin123');
    }

    // 种子演示项目
    const countResult = await client.query('SELECT COUNT(*) as cnt FROM projects');
    const demoCount = parseInt(countResult.rows[0].cnt, 10);
    if (demoCount === 0) {
      const demoProjects = [
        { name:'迪拜帆船酒店', description:'迪拜帆船酒店试点期资产审核，总投资5000万元用于装修升级及运营资金。', amount:50000000, amount_cn:'伍仟万元整', category:'酒店', applicant_phone:'13900001111', applicant_name:'张明远', status:'submitted', files:JSON.stringify([{name:'投资意向书_v3.pdf',size:'2.4MB'},{name:'尽职调查报告_完整版.pdf',size:'8.1MB'},{name:'财务模型_2026Q2.xlsx',size:'1.7MB'}]), timeline:JSON.stringify([{action:'提交审批',date:'2026-06-10 09:30',actor:'张明远'},{action:'进入审批流程',date:'2026-06-10 10:15',actor:'系统'}]) },
        { name:'三亚康莱德', description:'三亚康莱德度假酒店试点期资产审核，总投资2000万元用于设施改造及服务升级。', amount:20000000, amount_cn:'贰仟万元整', category:'酒店', applicant_phone:'13900002222', applicant_name:'李思雨', status:'approved', files:JSON.stringify([{name:'融资计划书.pdf',size:'3.2MB'},{name:'技术评估报告.pdf',size:'5.6MB'}]), timeline:JSON.stringify([{action:'提交审批',date:'2026-06-08 14:20',actor:'李思雨'},{action:'进入审批流程',date:'2026-06-08 14:35',actor:'系统'},{action:'审批通过',date:'2026-06-09 10:00',actor:'管理员'}]) },
        { name:'香港文华东方', description:'香港文华东方酒店试点期资产审核，天使轮投资300万元，已获多家OTA平台合作意向。', amount:3000000, amount_cn:'叁佰万元整', category:'酒店', applicant_phone:'13900001111', applicant_name:'张明远', status:'rejected', reject_reason:'投资额超出当前试点期预算上限，建议调整至200万以内重新提交。', files:JSON.stringify([{name:'商业计划书.pdf',size:'1.8MB'}]), timeline:JSON.stringify([{action:'提交审批',date:'2026-06-05 11:00',actor:'张明远'},{action:'审批不通过',date:'2026-06-06 15:30',actor:'管理员',remark:'投资额超出试点期预算上限'}]) },
      ];
      for (const p of demoProjects) {
        await client.query(
          'INSERT INTO projects (name,description,amount,ota_revenue,applicant_phone,applicant_name,status,reject_reason,files,timeline) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)',
          [p.name,p.description,p.amount,p.ota_revenue||0,p.applicant_phone,p.applicant_name,p.status,p.reject_reason||'',p.files,p.timeline]
        );
      }
      // 种子演示用户
      await client.query(
        'INSERT INTO users (phone, password, name, role, status) VALUES ($1, $2, $3, $4, $5) ON CONFLICT (phone) DO NOTHING',
        ['13900001111', bcrypt.hashSync('123456', 10), '张明远', 'initiator', 'approved']
      );
      await client.query(
        'INSERT INTO users (phone, password, name, role, status) VALUES ($1, $2, $3, $4, $5) ON CONFLICT (phone) DO NOTHING',
        ['13900002222', bcrypt.hashSync('123456', 10), '李思雨', 'approver', 'approved']
      );
      await client.query(
        'INSERT INTO users (phone, password, name, role, status) VALUES ($1, $2, $3, $4, $5) ON CONFLICT (phone) DO NOTHING',
        ['13900003333', bcrypt.hashSync('123456', 10), '王建国', 'initiator', 'pending']
      );
      console.log('✅ 演示数据已创建');
    }
    console.log('✅ PostgreSQL 数据库初始化完成');
  } catch (err) {
    console.error('❌ 数据库初始化失败:', err.message);
    process.exit(1);
  } finally {
    client.release();
  }
}

// ── 中间件 ──────────────────────────────────────
app.use(express.json());
app.use(express.static(path.join(__dirname, '..', 'public')));

// Supabase Storage 客户端
let supabase = null;
if (SUPABASE_URL && SUPABASE_SERVICE_KEY) {
  supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_KEY);
  console.log('✅ Supabase Storage 已连接');
}

// 初始化 Storage Bucket
async function initStorage() {
  if (!supabase) {
    console.log('⚠️ Supabase Storage 未配置，文件上传不可用');
    return;
  }
  try {
    const { data: buckets, error: listError } = await supabase.storage.listBuckets();
    if (listError) {
      console.error('⚠️ 列出 Storage bucket 失败:', listError.message);
      supabase = null; // 标记不可用，回退到本地模式
      return;
    }
    const hasUploads = buckets?.some(b => b.name === 'uploads');
    if (!hasUploads) {
      const { error } = await supabase.storage.createBucket('uploads', {
        public: true,
        fileSizeLimit: 20971520 // 20MB
      });
      if (error) {
        console.error('⚠️ 创建 Storage bucket 失败:', error.message);
        supabase = null; // 标记不可用
        return;
      }
      console.log('✅ Storage bucket "uploads" 已创建');
    } else {
      console.log('✅ Storage bucket "uploads" 已存在');
    }
  } catch (err) {
    console.error('⚠️ Storage bucket 初始化异常:', err.message);
    supabase = null; // 标记不可用，回退
  }
}

// 文件上传配置（内存存储，直接传到 Supabase Storage）
const storage = multer.memoryStorage();
const upload = multer({ storage, limits: { fileSize: 20 * 1024 * 1024 } });

// 上传到 Supabase Storage 的辅助函数
async function uploadToStorage(file, folder = '') {
  if (!supabase) throw new Error('文件存储服务未就绪，请联系管理员');
  const ext = path.extname(file.originalname);
  const safeName = folder
    ? `${folder}/${Date.now()}-${Math.round(Math.random() * 1E9)}${ext}`
    : `${Date.now()}-${Math.round(Math.random() * 1E9)}${ext}`;

  const { data, error } = await supabase.storage
    .from('uploads')
    .upload(safeName, file.buffer, { contentType: file.mimetype, upsert: true });

  if (error) throw new Error('上传失败: ' + error.message);

  const { data: urlData } = supabase.storage
    .from('uploads')
    .getPublicUrl(safeName);

  return urlData.publicUrl;
}

// JWT 认证中间件
function auth(req, res, next) {
  const token = req.headers.authorization?.replace('Bearer ', '');
  if (!token) return res.status(401).json({ error: '请先登录' });
  try {
    req.user = jwt.verify(token, JWT_SECRET);
    next();
  } catch (e) {
    return res.status(401).json({ error: '登录已过期，请重新登录' });
  }
}

// 管理员权限中间件
function adminOnly(req, res, next) {
  if (req.user.role !== 'admin') return res.status(403).json({ error: '仅管理员可操作' });
  next();
}

// ── 认证 API ────────────────────────────────────

// 注册
app.post('/api/auth/register', async (req, res) => {
  try {
    const { phone, password, name } = req.body;
    if (!phone || !password || !name) return res.status(400).json({ error: '手机号、密码、姓名为必填' });
    if (!/^1[3-9]\d{9}$/.test(phone)) return res.status(400).json({ error: '手机号格式不正确' });
    if (password.length < 6) return res.status(400).json({ error: '密码至少6位' });

    const existing = await pool.query('SELECT id, status FROM users WHERE phone = $1', [phone]);
    if (existing.rows.length > 0) {
      const u = existing.rows[0];
      if (u.status === 'pending') return res.json({ ok: true, message: '您的注册申请正在审核中，请等待管理员通过' });
      if (u.status === 'rejected') return res.status(400).json({ error: '您的注册申请已被拒绝，请联系管理员' });
      return res.status(400).json({ error: '该手机号已注册' });
    }

    const hash = bcrypt.hashSync(password, 10);
    await pool.query(
      'INSERT INTO users (phone, password, name, role, status) VALUES ($1, $2, $3, $4, $5)',
      [phone, hash, name, 'initiator', 'pending']
    );
    res.json({ ok: true, message: '注册申请已提交，请等待管理员审核（管理员将为您分配权限角色）' });
  } catch (e) { res.status(500).json({ error: '服务器错误: ' + e.message }); }
});

// 登录
app.post('/api/auth/login', async (req, res) => {
  try {
    const { phone, password } = req.body;
    if (!phone || !password) return res.status(400).json({ error: '手机号和密码为必填' });

    const result = await pool.query('SELECT * FROM users WHERE phone = $1', [phone]);
    if (result.rows.length === 0) return res.status(400).json({ error: '手机号未注册' });

    const user = result.rows[0];
    if (user.status === 'pending') return res.status(400).json({ error: '您的账号正在审核中，请等待管理员通过' });
    if (user.status === 'rejected') return res.status(400).json({ error: '您的注册申请已被拒绝' });
    if (!bcrypt.compareSync(password, user.password)) return res.status(400).json({ error: '密码错误' });

    const token = jwt.sign(
      { phone: user.phone, name: user.name, role: user.role, status: user.status },
      JWT_SECRET,
      { expiresIn: '7d' }
    );
    res.json({ ok: true, token, user: { phone: user.phone, name: user.name, role: user.role } });
  } catch (e) { res.status(500).json({ error: '服务器错误: ' + e.message }); }
});

// 获取当前用户信息
app.get('/api/auth/me', auth, async (req, res) => {
  try {
    const result = await pool.query('SELECT phone, name, role, status, created_at FROM users WHERE phone = $1', [req.user.phone]);
    if (result.rows.length === 0) return res.status(404).json({ error: '用户不存在' });
    res.json({ ok: true, user: result.rows[0] });
  } catch (e) { res.status(500).json({ error: '服务器错误: ' + e.message }); }
});

// ── 管理员 API ──────────────────────────────────

// 获取待审核用户列表
app.get('/api/admin/pending-users', auth, adminOnly, async (req, res) => {
  try {
    const result = await pool.query('SELECT id, phone, name, role, status, created_at FROM users WHERE status = $1 ORDER BY created_at DESC', ['pending']);
    res.json({ ok: true, users: result.rows, count: result.rows.length });
  } catch (e) { res.status(500).json({ error: '服务器错误: ' + e.message }); }
});

// 获取所有已审核用户
app.get('/api/admin/users', auth, adminOnly, async (req, res) => {
  try {
    const result = await pool.query('SELECT id, phone, name, role, status, created_at FROM users WHERE status != $1 ORDER BY created_at DESC', ['pending']);
    res.json({ ok: true, users: result.rows });
  } catch (e) { res.status(500).json({ error: '服务器错误: ' + e.message }); }
});

// 修改已审核用户的权限角色
app.put('/api/admin/users/:id', auth, adminOnly, async (req, res) => {
  try {
    const { role } = req.body;
    if (!['initiator', 'approver', 'admin'].includes(role)) {
      return res.status(400).json({ error: '无效的角色类型' });
    }

    const check = await pool.query('SELECT id, phone, name, role, status FROM users WHERE id = $1', [req.params.id]);
    if (check.rows.length === 0) return res.status(404).json({ error: '用户不存在' });

    const user = check.rows[0];
    if (user.status !== 'approved') return res.status(400).json({ error: '只能修改已审核通过的用户' });
    if (user.phone === ADMIN_PHONE) return res.status(400).json({ error: '不能修改超级管理员的角色' });
    if (user.role === role) return res.status(400).json({ error: '角色未改变' });

    await pool.query('UPDATE users SET role = $1, updated_at = NOW() WHERE id = $2', [role, req.params.id]);

    const roleNames = { admin: '管理员', approver: '审批人', initiator: '流程发起人' };
    res.json({ ok: true, message: `已将 ${user.name} 的角色修改为「${roleNames[role]}」` });
  } catch (e) { res.status(500).json({ error: '服务器错误: ' + e.message }); }
});

// 审核用户（通过/拒绝，通过时可分配角色）
app.post('/api/admin/review-user', auth, adminOnly, async (req, res) => {
  try {
    const { phone, action, role } = req.body;
    if (!phone || !['approve', 'reject'].includes(action)) return res.status(400).json({ error: '参数错误' });

    const check = await pool.query('SELECT id FROM users WHERE phone = $1 AND status = $2', [phone, 'pending']);
    if (check.rows.length === 0) return res.status(404).json({ error: '用户不存在或已审核' });

    if (action === 'approve') {
      const assignedRole = (role === 'approver' || role === 'initiator') ? role : 'initiator';
      await pool.query('UPDATE users SET status = $1, role = $2, updated_at = NOW() WHERE phone = $3', ['approved', assignedRole, phone]);
      const roleLabel = assignedRole === 'approver' ? '审批人' : '流程发起人';
      res.json({ ok: true, message: '已通过，角色：' + roleLabel });
    } else {
      await pool.query('UPDATE users SET status = $1, updated_at = NOW() WHERE phone = $2', ['rejected', phone]);
      res.json({ ok: true, message: '已拒绝' });
    }
  } catch (e) { res.status(500).json({ error: '服务器错误: ' + e.message }); }
});

// ── 项目 API ────────────────────────────────────

// 获取项目列表
app.get('/api/projects', auth, async (req, res) => {
  try {
    const { status, category } = req.query;
    const canViewAll = req.user.role === 'admin' || req.user.role === 'approver';

    let sql = 'SELECT * FROM projects WHERE 1=1';
    const params = [];
    let paramIdx = 1;

    if (!canViewAll) {
      sql += ` AND applicant_phone = $${paramIdx++}`;
      params.push(req.user.phone);
    }
    if (status && status !== 'all') {
      sql += ` AND status = $${paramIdx++}`;
      params.push(status);
    }
    if (category && category !== 'all') {
      sql += ` AND category = $${paramIdx++}`;
      params.push(category);
    }
    sql += ' ORDER BY updated_at DESC';

    const projectsResult = await pool.query(sql, params);

    // 统计数据
    let statsSql, statsParams;
    if (canViewAll) {
      statsSql = "SELECT COUNT(*) as total, COUNT(*) FILTER (WHERE status IN ('submitted','resubmitted')) as pending, COUNT(*) FILTER (WHERE status = 'approved') as approved, COUNT(*) FILTER (WHERE status = 'rejected') as rejected FROM projects";
      statsParams = [];
    } else {
      statsSql = "SELECT COUNT(*) as total, COUNT(*) FILTER (WHERE status IN ('submitted','resubmitted')) as pending, COUNT(*) FILTER (WHERE status = 'approved') as approved, COUNT(*) FILTER (WHERE status = 'rejected') as rejected FROM projects WHERE applicant_phone = $1";
      statsParams = [req.user.phone];
    }
    const statsResult = await pool.query(statsSql, statsParams);
    const stats = statsResult.rows[0];
    stats.total = parseInt(stats.total, 10);
    stats.pending = parseInt(stats.pending, 10);
    stats.approved = parseInt(stats.approved, 10);
    stats.rejected = parseInt(stats.rejected, 10);

    res.json({ ok: true, projects: projectsResult.rows, stats });
  } catch (e) { res.status(500).json({ error: '服务器错误: ' + e.message }); }
});

// 获取单个项目
app.get('/api/projects/:id', auth, async (req, res) => {
  try {
    const result = await pool.query('SELECT * FROM projects WHERE id = $1', [req.params.id]);
    if (result.rows.length === 0) return res.status(404).json({ error: '项目不存在' });

    const project = result.rows[0];
    const canViewAll = req.user.role === 'admin' || req.user.role === 'approver';
    if (!canViewAll && project.applicant_phone !== req.user.phone) {
      return res.status(403).json({ error: '无权查看' });
    }
    project.files = JSON.parse(project.files || '[]');
    project.timeline = JSON.parse(project.timeline || '[]');
    project.voucher_images = JSON.parse(project.voucher_images || '[]');
    res.json({ ok: true, project });
  } catch (e) { res.status(500).json({ error: '服务器错误: ' + e.message }); }
});

// 创建项目
app.post('/api/projects', auth, async (req, res) => {
  try {
    const { name, description, amount, ota_revenue, files } = req.body;
    if (!name || !amount) return res.status(400).json({ error: '项目名称和投资金额为必填' });

    const timeline = JSON.stringify([{ action: '提交审批', date: new Date().toISOString().slice(0, 16).replace('T', ' '), actor: req.user.name }]);
    const fileList = JSON.stringify(files || []);

    const result = await pool.query(
      `INSERT INTO projects (name, description, amount, ota_revenue, applicant_phone, applicant_name, status, files, timeline)
       VALUES ($1, $2, $3, $4, $5, $6, 'submitted', $7, $8) RETURNING id`,
      [name, description || '', amount, ota_revenue || 0, req.user.phone, req.user.name, fileList, timeline]
    );

    res.json({ ok: true, id: result.rows[0].id, message: '审批申请已提交' });
  } catch (e) { res.status(500).json({ error: '服务器错误: ' + e.message }); }
});

// 审批操作
app.post('/api/projects/:id/review', auth, async (req, res) => {
  try {
    if (req.user.role !== 'admin' && req.user.role !== 'approver') {
      return res.status(403).json({ error: '仅管理员或审批人可操作' });
    }
    const { action, comment } = req.body;
    if (!['approve', 'reject'].includes(action)) return res.status(400).json({ error: '操作类型错误' });

    const result = await pool.query('SELECT * FROM projects WHERE id = $1', [req.params.id]);
    if (result.rows.length === 0) return res.status(404).json({ error: '项目不存在' });

    const project = result.rows[0];
    if (!['submitted', 'resubmitted'].includes(project.status)) return res.status(400).json({ error: '当前状态不可审批' });

    const timeline = JSON.parse(project.timeline || '[]');
    const now = new Date().toISOString().slice(0, 16).replace('T', ' ');

    if (action === 'approve') {
      timeline.push({ action: '审批通过', date: now, actor: req.user.name });
      await pool.query('UPDATE projects SET status = $1, timeline = $2, updated_at = NOW() WHERE id = $3',
        ['approved', JSON.stringify(timeline), req.params.id]);
      res.json({ ok: true, message: '已通过，进入放款流程', newStatus: 'approved' });
    } else {
      timeline.push({ action: '审批不通过', date: now, actor: req.user.name, remark: comment || '' });
      await pool.query('UPDATE projects SET status = $1, reject_reason = $2, reject_date = $3, timeline = $4, updated_at = NOW() WHERE id = $5',
        ['rejected', comment || '', now, JSON.stringify(timeline), req.params.id]);
      res.json({ ok: true, message: '已退回', newStatus: 'rejected' });
    }
  } catch (e) { res.status(500).json({ error: '服务器错误: ' + e.message }); }
});

// 重新提交
app.post('/api/projects/:id/resubmit', auth, async (req, res) => {
  try {
    const { amount, ota_revenue, new_files } = req.body;
    const result = await pool.query('SELECT * FROM projects WHERE id = $1', [req.params.id]);
    if (result.rows.length === 0 || result.rows[0].status !== 'rejected') return res.status(400).json({ error: '仅可对已退回项目重新提交' });

    const project = result.rows[0];
    if (project.applicant_phone !== req.user.phone && req.user.role !== 'admin' && req.user.role !== 'approver') return res.status(403).json({ error: '无权操作' });

    const timeline = JSON.parse(project.timeline || '[]');
    const now = new Date().toISOString().slice(0, 16).replace('T', ' ');
    timeline.push({ action: '修改后重新提交', date: now, actor: req.user.name });

    let files = JSON.parse(project.files || '[]');
    if (new_files && new_files.length) files = new_files;

    await pool.query(
      'UPDATE projects SET amount = $1, ota_revenue = $2, reject_reason = $3, files = $4, timeline = $5, status = $6, updated_at = NOW() WHERE id = $7',
      [amount || project.amount, ota_revenue !== undefined ? ota_revenue : project.ota_revenue, '', JSON.stringify(files), JSON.stringify(timeline), 'resubmitted', req.params.id]
    );
    res.json({ ok: true, message: '已重新提交审批' });
  } catch (e) { res.status(500).json({ error: '服务器错误: ' + e.message }); }
});

// 上传凭证
app.post('/api/projects/:id/voucher', auth, upload.array('vouchers', 9), async (req, res) => {
  try {
    const result = await pool.query('SELECT * FROM projects WHERE id = $1', [req.params.id]);
    if (result.rows.length === 0 || result.rows[0].status !== 'approved') return res.status(400).json({ error: '仅审批通过的项目可上传凭证' });

    const project = result.rows[0];
    const timeline = JSON.parse(project.timeline || '[]');
    const now = new Date().toISOString().slice(0, 16).replace('T', ' ');
    const existing = JSON.parse(project.voucher_images || '[]');

    const newImages = [];
    for (const f of (req.files || [])) {
      try {
        const publicUrl = await uploadToStorage(f, 'vouchers');
        newImages.push({
          name: f.originalname,
          path: publicUrl,
          size: (f.size / 1024 / 1024).toFixed(1) + 'MB',
          uploaded_at: now
        });
      } catch (uploadErr) {
        console.error('凭证上传失败:', f.originalname, uploadErr.message);
      }
    }
    const allImages = [...existing, ...newImages];

    if (allImages.length > 0 && !timeline.some(t => t.action === '上传放款凭证')) {
      timeline.push({ action: '上传放款凭证', date: now, actor: req.user.name });
    }

    await pool.query('UPDATE projects SET voucher_images = $1, timeline = $2, updated_at = NOW() WHERE id = $3',
      [JSON.stringify(allImages), JSON.stringify(timeline), req.params.id]);
    res.json({ ok: true, images: allImages, message: `已上传 ${newImages.length} 个凭证` });
  } catch (e) { res.status(500).json({ error: '服务器错误: ' + e.message }); }
});

// 确认完成放款
app.post('/api/projects/:id/complete', auth, async (req, res) => {
  try {
    const result = await pool.query('SELECT * FROM projects WHERE id = $1', [req.params.id]);
    if (result.rows.length === 0 || result.rows[0].status !== 'approved') return res.status(400).json({ error: '仅审批通过的项目可确认放款' });

    const project = result.rows[0];
    const timeline = JSON.parse(project.timeline || '[]');
    const now = new Date().toISOString().slice(0, 16).replace('T', ' ');
    timeline.push({ action: '放款完成', date: now, actor: req.user.name });

    await pool.query('UPDATE projects SET status = $1, timeline = $2, updated_at = NOW() WHERE id = $3',
      ['completed', JSON.stringify(timeline), req.params.id]);
    res.json({ ok: true, message: '放款流程已完成' });
  } catch (e) { res.status(500).json({ error: '服务器错误: ' + e.message }); }
});

// 删除项目
app.delete('/api/projects/:id', auth, async (req, res) => {
  try {
    if (req.user.role !== 'admin') return res.status(403).json({ error: '仅管理员可删除项目' });
    const result = await pool.query('SELECT * FROM projects WHERE id = $1', [req.params.id]);
    if (result.rows.length === 0) return res.status(404).json({ error: '项目不存在' });
    await pool.query('DELETE FROM projects WHERE id = $1', [req.params.id]);
    res.json({ ok: true, message: '项目已删除' });
  } catch (e) { res.status(500).json({ error: '服务器错误: ' + e.message }); }
});

// 文件上传（→ Supabase Storage）
app.post('/api/upload', auth, upload.single('file'), async (req, res) => {
  if (!req.file) return res.status(400).json({ error: '请选择文件' });
  try {
    const publicUrl = await uploadToStorage(req.file);
    res.json({ ok: true, file: { name: req.file.originalname, size: (req.file.size / 1024 / 1024).toFixed(1) + 'MB', path: publicUrl } });
  } catch (e) {
    res.status(500).json({ error: '文件上传失败: ' + e.message });
  }
});

// ── 静态文件回退 ────────────────────────────────
app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, '..', 'public', 'index.html'));
});

// ── 启动 ────────────────────────────────────────
initDB().then(() => {
  return initStorage();
}).then(() => {
  app.listen(PORT, () => {
    console.log(`🚀 CHUAN审批系统已启动: http://localhost:${PORT}`);
    console.log(`👑 管理员: ${ADMIN_PHONE} / admin123`);
    console.log(`📎 审批人: 13900002222 / 123456 (李思雨)`);
    console.log(`📝 发起人: 13900001111 / 123456 (张明远)`);
  });
}).catch(err => {
  console.error('❌ 启动失败:', err.message);
  process.exit(1);
});
