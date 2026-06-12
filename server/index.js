const express = require('express');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const Database = require('better-sqlite3');
const path = require('path');
const fs = require('fs');
const multer = require('multer');

const app = express();
const PORT = process.env.PORT || 3000;
const JWT_SECRET = process.env.JWT_SECRET || 'chuan-approval-secret-key-2026';
const ADMIN_PHONE = '18618330399';

// ── 数据库初始化 ──────────────────────────────────
const DB_PATH = path.join(__dirname, 'data.db');
fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
const db = new Database(DB_PATH);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    phone TEXT UNIQUE NOT NULL,
    password TEXT NOT NULL,
    name TEXT NOT NULL,
    role TEXT DEFAULT 'initiator' CHECK(role IN ('initiator','approver','admin')),
    status TEXT DEFAULT 'pending' CHECK(status IN ('pending','approved','rejected')),
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS projects (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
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
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );
`);

// 种子管理员
const existingAdmin = db.prepare('SELECT id FROM users WHERE phone = ?').get(ADMIN_PHONE);
if (!existingAdmin) {
  const hash = bcrypt.hashSync('admin123', 10);
  db.prepare('INSERT INTO users (phone, password, name, role, status) VALUES (?, ?, ?, ?, ?)')
    .run(ADMIN_PHONE, hash, '管理员', 'admin', 'approved');
  console.log('✅ 管理员已创建: ' + ADMIN_PHONE + ' / admin123');
}

// 种子演示项目
const demoCount = db.prepare('SELECT COUNT(*) as cnt FROM projects').get().cnt;
if (demoCount === 0) {
  const demoProjects = [
    { name:'迪拜帆船酒店', description:'迪拜帆船酒店试点期资产审核，总投资5000万元用于装修升级及运营资金。', amount:50000000, amount_cn:'伍仟万元整', category:'酒店', applicant_phone:'13900001111', applicant_name:'张明远', status:'submitted', files:JSON.stringify([{name:'投资意向书_v3.pdf',size:'2.4MB'},{name:'尽职调查报告_完整版.pdf',size:'8.1MB'},{name:'财务模型_2026Q2.xlsx',size:'1.7MB'}]), timeline:JSON.stringify([{action:'提交审批',date:'2026-06-10 09:30',actor:'张明远'},{action:'进入审批流程',date:'2026-06-10 10:15',actor:'系统'}]) },
    { name:'三亚康莱德', description:'三亚康莱德度假酒店试点期资产审核，总投资2000万元用于设施改造及服务升级。', amount:20000000, amount_cn:'贰仟万元整', category:'酒店', applicant_phone:'13900002222', applicant_name:'李思雨', status:'approved', files:JSON.stringify([{name:'融资计划书.pdf',size:'3.2MB'},{name:'技术评估报告.pdf',size:'5.6MB'}]), timeline:JSON.stringify([{action:'提交审批',date:'2026-06-08 14:20',actor:'李思雨'},{action:'进入审批流程',date:'2026-06-08 14:35',actor:'系统'},{action:'审批通过',date:'2026-06-09 10:00',actor:'管理员'}]) },
    { name:'香港文华东方', description:'香港文华东方酒店试点期资产审核，天使轮投资300万元，已获多家OTA平台合作意向。', amount:3000000, amount_cn:'叁佰万元整', category:'酒店', applicant_phone:'13900001111', applicant_name:'张明远', status:'rejected', reject_reason:'投资额超出当前试点期预算上限，建议调整至200万以内重新提交。', files:JSON.stringify([{name:'商业计划书.pdf',size:'1.8MB'}]), timeline:JSON.stringify([{action:'提交审批',date:'2026-06-05 11:00',actor:'张明远'},{action:'审批不通过',date:'2026-06-06 15:30',actor:'管理员',remark:'投资额超出试点期预算上限'}]) },
  ];
  const insert = db.prepare('INSERT INTO projects (name,description,amount,ota_revenue,applicant_phone,applicant_name,status,reject_reason,files,timeline) VALUES (?,?,?,?,?,?,?,?,?,?)');
  demoProjects.forEach(p => insert.run(p.name,p.description,p.amount,p.ota_revenue||0,p.applicant_phone,p.applicant_name,p.status,p.reject_reason||'',p.files,p.timeline));
  // 种子演示用户
  db.prepare('INSERT OR IGNORE INTO users (phone, password, name, role, status) VALUES (?, ?, ?, ?, ?)').run('13900001111', bcrypt.hashSync('123456', 10), '张明远', 'initiator', 'approved');
  db.prepare('INSERT OR IGNORE INTO users (phone, password, name, role, status) VALUES (?, ?, ?, ?, ?)').run('13900002222', bcrypt.hashSync('123456', 10), '李思雨', 'approver', 'approved');
  db.prepare('INSERT OR IGNORE INTO users (phone, password, name, role, status) VALUES (?, ?, ?, ?, ?)').run('13900003333', bcrypt.hashSync('123456', 10), '王建国', 'initiator', 'pending');
  console.log('✅ 演示数据已创建');
}

// ── 中间件 ──────────────────────────────────────
app.use(express.json());
app.use(express.static(path.join(__dirname, '..', 'public')));

// 文件上传配置
const uploadDir = path.join(__dirname, 'uploads');
fs.mkdirSync(uploadDir, { recursive: true });
const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, uploadDir),
  filename: (req, file, cb) => {
    // 保留原始扩展名，确保浏览器能识别文件类型
    const ext = path.extname(file.originalname);
    const safeName = Date.now() + '-' + Math.round(Math.random() * 1E9) + ext;
    cb(null, safeName);
  }
});
const upload = multer({ storage, limits: { fileSize: 20 * 1024 * 1024 } });
app.use('/uploads', express.static(uploadDir));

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
app.post('/api/auth/register', (req, res) => {
  const { phone, password, name } = req.body;
  if (!phone || !password || !name) return res.status(400).json({ error: '手机号、密码、姓名为必填' });
  if (!/^1[3-9]\d{9}$/.test(phone)) return res.status(400).json({ error: '手机号格式不正确' });
  if (password.length < 6) return res.status(400).json({ error: '密码至少6位' });

  const existing = db.prepare('SELECT id, status FROM users WHERE phone = ?').get(phone);
  if (existing) {
    if (existing.status === 'pending') return res.json({ ok: true, message: '您的注册申请正在审核中，请等待管理员通过' });
    if (existing.status === 'rejected') return res.status(400).json({ error: '您的注册申请已被拒绝，请联系管理员' });
    return res.status(400).json({ error: '该手机号已注册' });
  }

  const hash = bcrypt.hashSync(password, 10);
  db.prepare('INSERT INTO users (phone, password, name, role, status) VALUES (?, ?, ?, ?, ?)')
    .run(phone, hash, name, 'initiator', 'pending');
  res.json({ ok: true, message: '注册申请已提交，请等待管理员审核（管理员将为您分配权限角色）' });
});

// 登录
app.post('/api/auth/login', (req, res) => {
  const { phone, password } = req.body;
  if (!phone || !password) return res.status(400).json({ error: '手机号和密码为必填' });

  const user = db.prepare('SELECT * FROM users WHERE phone = ?').get(phone);
  if (!user) return res.status(400).json({ error: '手机号未注册' });
  if (user.status === 'pending') return res.status(400).json({ error: '您的账号正在审核中，请等待管理员通过' });
  if (user.status === 'rejected') return res.status(400).json({ error: '您的注册申请已被拒绝' });
  if (!bcrypt.compareSync(password, user.password)) return res.status(400).json({ error: '密码错误' });

  const token = jwt.sign(
    { phone: user.phone, name: user.name, role: user.role, status: user.status },
    JWT_SECRET,
    { expiresIn: '7d' }
  );
  res.json({ ok: true, token, user: { phone: user.phone, name: user.name, role: user.role } });
});

// 获取当前用户信息
app.get('/api/auth/me', auth, (req, res) => {
  const user = db.prepare('SELECT phone, name, role, status, created_at FROM users WHERE phone = ?').get(req.user.phone);
  if (!user) return res.status(404).json({ error: '用户不存在' });
  res.json({ ok: true, user });
});

// ── 管理员 API ──────────────────────────────────

// 获取待审核用户列表
app.get('/api/admin/pending-users', auth, adminOnly, (req, res) => {
  const users = db.prepare('SELECT id, phone, name, role, status, created_at FROM users WHERE status = ? ORDER BY created_at DESC').all('pending');
  res.json({ ok: true, users, count: users.length });
});

// 获取所有已审核用户
app.get('/api/admin/users', auth, adminOnly, (req, res) => {
  const users = db.prepare('SELECT id, phone, name, role, status, created_at FROM users WHERE status != ? ORDER BY created_at DESC').all('pending');
  res.json({ ok: true, users });
});

// 审核用户（通过/拒绝，通过时可分配角色）
app.post('/api/admin/review-user', auth, adminOnly, (req, res) => {
  const { phone, action, role } = req.body;
  if (!phone || !['approve', 'reject'].includes(action)) return res.status(400).json({ error: '参数错误' });

  const user = db.prepare('SELECT id FROM users WHERE phone = ? AND status = ?').get(phone, 'pending');
  if (!user) return res.status(404).json({ error: '用户不存在或已审核' });

  if (action === 'approve') {
    const assignedRole = (role === 'approver' || role === 'initiator') ? role : 'initiator';
    db.prepare('UPDATE users SET status = ?, role = ?, updated_at = CURRENT_TIMESTAMP WHERE phone = ?')
      .run('approved', assignedRole, phone);
    const roleLabel = assignedRole === 'approver' ? '审批人' : '流程发起人';
    res.json({ ok: true, message: '已通过，角色：' + roleLabel });
  } else {
    db.prepare('UPDATE users SET status = ?, updated_at = CURRENT_TIMESTAMP WHERE phone = ?')
      .run('rejected', phone);
    res.json({ ok: true, message: '已拒绝' });
  }
});

// ── 项目 API ────────────────────────────────────

// 获取项目列表（管理员和审批人看全部，发起人只能看自己的）
app.get('/api/projects', auth, (req, res) => {
  const { status, category } = req.query;
  let sql = 'SELECT * FROM projects WHERE 1=1';
  const params = [];
  const canViewAll = req.user.role === 'admin' || req.user.role === 'approver';

  if (!canViewAll) {
    sql += ' AND applicant_phone = ?';
    params.push(req.user.phone);
  }
  if (status && status !== 'all') {
    sql += ' AND status = ?';
    params.push(status);
  }
  if (category && category !== 'all') {
    sql += ' AND category = ?';
    params.push(category);
  }
  sql += ' ORDER BY updated_at DESC';

  const projects = db.prepare(sql).all(...params);
  const statsQuery = canViewAll
    ? 'SELECT COUNT(*) as total, SUM(CASE WHEN status IN (\'submitted\',\'resubmitted\') THEN 1 ELSE 0 END) as pending, SUM(CASE WHEN status = \'approved\' THEN 1 ELSE 0 END) as approved, SUM(CASE WHEN status = \'rejected\' THEN 1 ELSE 0 END) as rejected FROM projects'
    : 'SELECT COUNT(*) as total, SUM(CASE WHEN status IN (\'submitted\',\'resubmitted\') THEN 1 ELSE 0 END) as pending, SUM(CASE WHEN status = \'approved\' THEN 1 ELSE 0 END) as approved, SUM(CASE WHEN status = \'rejected\' THEN 1 ELSE 0 END) as rejected FROM projects WHERE applicant_phone = ?';
  const stats = db.prepare(statsQuery).get(...(canViewAll ? [] : [req.user.phone]));

  res.json({ ok: true, projects, stats });
});

// 获取单个项目
app.get('/api/projects/:id', auth, (req, res) => {
  const project = db.prepare('SELECT * FROM projects WHERE id = ?').get(req.params.id);
  if (!project) return res.status(404).json({ error: '项目不存在' });
  const canViewAll = req.user.role === 'admin' || req.user.role === 'approver';
  if (!canViewAll && project.applicant_phone !== req.user.phone) {
    return res.status(403).json({ error: '无权查看' });
  }
  project.files = JSON.parse(project.files || '[]');
  project.timeline = JSON.parse(project.timeline || '[]');
  project.voucher_images = JSON.parse(project.voucher_images || '[]');
  res.json({ ok: true, project });
});

// 创建项目（发起审批）
app.post('/api/projects', auth, (req, res) => {
  const { name, description, amount, ota_revenue, files } = req.body;
  if (!name || !amount) return res.status(400).json({ error: '项目名称和投资金额为必填' });

  const timeline = JSON.stringify([{ action: '提交审批', date: new Date().toISOString().slice(0, 16).replace('T', ' '), actor: req.user.name }]);
  const fileList = JSON.stringify(files || []);

  const result = db.prepare(`
    INSERT INTO projects (name, description, amount, ota_revenue, applicant_phone, applicant_name, status, files, timeline)
    VALUES (?, ?, ?, ?, ?, ?, 'submitted', ?, ?)
  `).run(name, description || '', amount, ota_revenue || 0, req.user.phone, req.user.name, fileList, timeline);

  res.json({ ok: true, id: result.lastInsertRowid, message: '审批申请已提交' });
});

// 审批操作（通过/不通过）—— 管理员和审批人可操作
app.post('/api/projects/:id/review', auth, (req, res) => {
  if (req.user.role !== 'admin' && req.user.role !== 'approver') {
    return res.status(403).json({ error: '仅管理员或审批人可操作' });
  }
  const { action, comment } = req.body;
  if (!['approve', 'reject'].includes(action)) return res.status(400).json({ error: '操作类型错误' });

  const project = db.prepare('SELECT * FROM projects WHERE id = ?').get(req.params.id);
  if (!project) return res.status(404).json({ error: '项目不存在' });
  if (!['submitted', 'resubmitted'].includes(project.status)) return res.status(400).json({ error: '当前状态不可审批' });

  const timeline = JSON.parse(project.timeline || '[]');
  const now = new Date().toISOString().slice(0, 16).replace('T', ' ');

  if (action === 'approve') {
    timeline.push({ action: '审批通过', date: now, actor: req.user.name });
    db.prepare('UPDATE projects SET status = ?, timeline = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?')
      .run('approved', JSON.stringify(timeline), req.params.id);
    res.json({ ok: true, message: '已通过，进入放款流程', newStatus: 'approved' });
  } else {
    timeline.push({ action: '审批不通过', date: now, actor: req.user.name, remark: comment || '' });
    db.prepare('UPDATE projects SET status = ?, reject_reason = ?, reject_date = ?, timeline = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?')
      .run('rejected', comment || '', now, JSON.stringify(timeline), req.params.id);
    res.json({ ok: true, message: '已退回', newStatus: 'rejected' });
  }
});

// 重新提交（修改后）
app.post('/api/projects/:id/resubmit', auth, (req, res) => {
  const { amount, ota_revenue, new_files } = req.body;
  const project = db.prepare('SELECT * FROM projects WHERE id = ?').get(req.params.id);
  if (!project || project.status !== 'rejected') return res.status(400).json({ error: '仅可对已退回项目重新提交' });
  if (project.applicant_phone !== req.user.phone && req.user.role !== 'admin' && req.user.role !== 'approver') return res.status(403).json({ error: '无权操作' });

  const timeline = JSON.parse(project.timeline || '[]');
  const now = new Date().toISOString().slice(0, 16).replace('T', ' ');
  timeline.push({ action: '修改后重新提交', date: now, actor: req.user.name });

  let files = JSON.parse(project.files || '[]');
  if (new_files && new_files.length) files = new_files;

  db.prepare('UPDATE projects SET amount = ?, ota_revenue = ?, reject_reason = ?, files = ?, timeline = ?, status = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?')
    .run(amount || project.amount, ota_revenue !== undefined ? ota_revenue : project.ota_revenue, '', JSON.stringify(files), JSON.stringify(timeline), 'resubmitted', req.params.id);
  res.json({ ok: true, message: '已重新提交审批' });
});

// 上传凭证
app.post('/api/projects/:id/voucher', auth, upload.array('vouchers', 9), (req, res) => {
  const project = db.prepare('SELECT * FROM projects WHERE id = ?').get(req.params.id);
  if (!project || project.status !== 'approved') return res.status(400).json({ error: '仅审批通过的项目可上传凭证' });

  const timeline = JSON.parse(project.timeline || '[]');
  const now = new Date().toISOString().slice(0, 16).replace('T', ' ');
  const existing = JSON.parse(project.voucher_images || '[]');

  const newImages = (req.files || []).map(f => ({
    name: f.originalname,
    path: '/uploads/' + f.filename,
    size: (f.size / 1024 / 1024).toFixed(1) + 'MB',
    uploaded_at: now
  }));
  const allImages = [...existing, ...newImages];

  if (allImages.length > 0 && !timeline.some(t => t.action === '上传放款凭证')) {
    timeline.push({ action: '上传放款凭证', date: now, actor: req.user.name });
  }

  db.prepare('UPDATE projects SET voucher_images = ?, timeline = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?')
    .run(JSON.stringify(allImages), JSON.stringify(timeline), req.params.id);
  res.json({ ok: true, images: allImages, message: `已上传 ${newImages.length} 个凭证` });
});

// 确认完成放款
app.post('/api/projects/:id/complete', auth, (req, res) => {
  const project = db.prepare('SELECT * FROM projects WHERE id = ?').get(req.params.id);
  if (!project || project.status !== 'approved') return res.status(400).json({ error: '仅审批通过的项目可确认放款' });

  const timeline = JSON.parse(project.timeline || '[]');
  const now = new Date().toISOString().slice(0, 16).replace('T', ' ');
  timeline.push({ action: '放款完成', date: now, actor: req.user.name });

  db.prepare('UPDATE projects SET status = ?, timeline = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?')
    .run('completed', JSON.stringify(timeline), req.params.id);
  res.json({ ok: true, message: '放款流程已完成' });
});

// 删除项目（仅管理员）
app.delete('/api/projects/:id', auth, (req, res) => {
  if (req.user.role !== 'admin') return res.status(403).json({ error: '仅管理员可删除项目' });
  const project = db.prepare('SELECT * FROM projects WHERE id = ?').get(req.params.id);
  if (!project) return res.status(404).json({ error: '项目不存在' });
  db.prepare('DELETE FROM projects WHERE id = ?').run(req.params.id);
  res.json({ ok: true, message: '项目已删除' });
});

// 文件上传
app.post('/api/upload', auth, upload.single('file'), (req, res) => {
  if (!req.file) return res.status(400).json({ error: '请选择文件' });
  res.json({ ok: true, file: { name: req.file.originalname, size: (req.file.size / 1024 / 1024).toFixed(1) + 'MB', path: '/uploads/' + req.file.filename } });
});

// ── 静态文件回退 ────────────────────────────────
app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, '..', 'public', 'index.html'));
});

// ── 启动 ────────────────────────────────────────
app.listen(PORT, () => {
  console.log(`🚀 CHUAN审批系统已启动: http://localhost:${PORT}`);
  console.log(`👑 管理员: ${ADMIN_PHONE} / admin123`);
  console.log(`📎 审批人: 13900002222 / 123456 (李思雨)`);
  console.log(`📝 发起人: 13900001111 / 123456 (张明远)`);
});
