import express from 'express';
import { DataTypes as T, Op } from 'sequelize';
import { randomUUID } from 'node:crypto';
import { saveOrder } from './models/Order.js';
const roles = {
  PENDING_MANAGER: 'MANAGER',
  PENDING_CFO: 'CFO',
  PENDING_APPROVAL: 'ADMIN'
};
const fail = (status, message) => {
  throw Object.assign(new Error(message), {
    status
  });
};
export function nextStatus(stage, decision, quantity) {
  if (!Object.hasOwn(roles, stage) || !['approve', 'reject'].includes(decision)) fail(400, 'Invalid approval decision.');
  if (decision === 'reject') return 'REJECTED';
  if (stage === 'PENDING_APPROVAL') return 'ACTIVE';
  return stage === 'PENDING_MANAGER' && quantity > 100 ? 'PENDING_CFO' : 'APPROVED';
}
export async function createApprovals(db, Order, env = process.env, fetchImpl = fetch) {
  const Actor = db.define('LabActor', {
    name: T.STRING,
    email: {
      type: T.STRING,
      unique: true
    },
    role: T.STRING,
    status: T.STRING,
    manager: T.INTEGER
  });
  const Session = db.define('LabSession', {
    token: {
      type: T.UUID,
      primaryKey: true
    },
    actor: T.INTEGER,
    expires: T.DATE
  });
  // Each row is both the review stage and its durable delivery queue entry.
  const Review = db.define('LabReview', {
    kind: T.STRING,
    record: T.INTEGER,
    stage: T.STRING,
    label: T.TEXT,
    role: T.STRING,
    token: {
      type: T.UUID,
      defaultValue: T.UUIDV4
    },
    owner: T.STRING,
    resume: T.TEXT,
    actor: T.INTEGER,
    decision: T.STRING,
    result: T.STRING,
    due: T.DATE,
    attempts: {
      type: T.INTEGER,
      defaultValue: 0
    }
  }, {
    indexes: [{
      unique: true,
      fields: ['kind', 'record', 'stage']
    }]
  });
  const Notice = db.define('LabNotice', {
    actor: T.INTEGER,
    message: T.TEXT
  });
  await db.sync();
  const qi = db.getQueryInterface();
  if (!(await qi.describeTable(Order.getTableName())).requester) await qi.addColumn(Order.getTableName(), 'requester', {
    type: T.INTEGER
  });
  for (const role of ['SALES_REP', 'MANAGER', 'CFO', 'ADMIN']) {
    const email = role.toLowerCase() + '@lab.invalid';
    await Actor.findOrCreate({
      where: {
        email
      },
      defaults: {
        role,
        name: role.replace('_', ' '),
        status: 'ACTIVE'
      }
    });
  }
  const router = express.Router();
  router.use(express.json({
    limit: '16kb'
  }));
  const active = async req => {
    const token = /(?:^|;\s*)lab6=([a-f0-9-]{36})(?:;|$)/.exec(req.headers.cookie || '')?.[1];
    const session = token && (await Session.findOne({
      where: {
        token,
        expires: {
          [Op.gt]: new Date()
        }
      }
    }));
    const actor = session && (await Actor.findByPk(session.actor));
    if (actor?.status !== 'ACTIVE') fail(401, 'Select an active demo identity.');
    return actor;
  };
  const review = (kind, record, stage, label, transaction) => Review.create({
    kind,
    record,
    stage,
    label,
    role: roles[stage],
    due: new Date()
  }, {
    transaction
  });
  router.get('/api/portal/actors', async (req, res) => res.json(await Actor.findAll({
    where: {
      status: 'ACTIVE'
    },
    attributes: ['id', 'name', 'role'],
    order: [['id', 'ASC']]
  })));
  router.post('/api/portal/session', async (req, res) => {
    const id = req.body?.actor;
    if (!Number.isSafeInteger(id) || id < 1) fail(400, 'Select a demo identity.');
    const actor = await Actor.findByPk(id);
    if (actor?.status !== 'ACTIVE') fail(403, 'Inactive identity.');
    const token = randomUUID();
    await Session.create({
      token,
      actor: actor.id,
      expires: new Date(Date.now() + 86400000)
    });
    res.cookie('lab6', token, {
      httpOnly: true,
      sameSite: 'strict',
      maxAge: 86400000
    }).json({
      id: actor.id,
      name: actor.name,
      role: actor.role
    });
  });
  router.get('/api/portal/session', async (req, res) => res.json(await active(req)));
  router.get('/api/portal/orders', async (req, res) => res.json(await Order.findAll({
    where: {
      requester: (await active(req)).id
    },
    order: [['id', 'DESC']]
  })));
  router.get('/api/portal/inbox', async (req, res) => {
    const actor = await active(req);
    const requests = await Review.findAll({
      where: {
        role: actor.role,
        result: null,
        resume: {
          [Op.ne]: null
        }
      },
      attributes: ['id', 'label', 'stage', 'decision'],
      order: [['id', 'ASC']]
    });
    res.json({
      requests,
      notifications: await Notice.findAll({
        where: {
          actor: actor.id
        },
        order: [['id', 'DESC']]
      })
    });
  });
  router.post('/api/portal/users', async (req, res) => {
    const actor = await active(req);
    if (actor.role !== 'MANAGER') fail(403, 'Manager required.');
    const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    if (!name || name.length > 160 || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) fail(400, 'Enter a name and valid email.');
    const user = await db.transaction(async transaction => {
      const [user, created] = await Actor.findOrCreate({
        where: {
          email
        },
        defaults: {
          name,
          manager: actor.id,
          role: 'SALES_REP',
          status: 'PENDING_APPROVAL'
        },
        transaction
      });
      if (!created) fail(409, 'This email already belongs to an account.');
      await review('user', user.id, user.status, name + ' · ' + email, transaction);
      return user;
    });
    res.status(201).json(user);
  });
  router.post('/api/portal/decisions', async (req, res) => {
    const actor = await active(req);
    const {
      id,
      stage,
      decision
    } = req.body || {};
    if (!Number.isSafeInteger(id) || id < 1) fail(400, 'Select a review.');
    const result = await db.transaction(async transaction => {
      const row = await Review.findByPk(id, {
        transaction,
        lock: true
      });
      if (!row || row.stage !== stage || !row.resume) fail(409, 'Review is unavailable.');
      if (row.role !== actor.role) fail(403, 'Wrong approver.');
      nextStatus(stage, decision, 1);
      if (row.decision) {
        if (row.actor !== actor.id || row.decision !== decision) fail(409, 'This stage already has a decision.');
        return row.result;
      }
      await row.update({
        decision,
        actor: actor.id,
        due: new Date(),
        attempts: 0
      }, {
        transaction
      });
    });
    if (result) return res.json({
      status: result
    });
    res.status(202).json({
      message: 'Decision submitted.'
    });
  });
  async function createOrder(req) {
    const actor = await active(req);
    if (actor.role !== 'SALES_REP') fail(403, 'Select a Sales Representative to order.');
    return db.transaction(async transaction => {
      const saved = await saveOrder(Order, req.get('Idempotency-Key'), req.body, {
        transaction,
        requester: actor.id
      });
      if (saved.created) await review('order', saved.order.id, 'PENDING_MANAGER', 'Order #' + saved.order.id + ' · ' + saved.order.quantity + ' × ' + saved.order.product + ' · ' + saved.order.supplier, transaction);
      return saved;
    });
  }
  const origin = new URL(env.N8N_URL || 'http://localhost:5678').origin;
  async function callback(req, operation) {
    return db.transaction(async transaction => {
      const row = await Review.findOne({
        where: {
          token: req.get('X-Review-Token') || null
        },
        transaction,
        lock: true
      });
      if (!row) fail(403, 'Invalid workflow credential.');
      return operation(row, transaction);
    });
  }
  router.post('/internal/reviews/register', async (req, res) => res.json(await callback(req, async (row, transaction) => {
    const owner = String(req.body.owner);
    if (row.result || row.owner && row.owner !== owner) return {
      accepted: false
    };
    const url = new URL(req.body.resume);
    if (url.origin !== origin || !url.pathname.startsWith('/webhook-waiting/')) fail(400, 'Unexpected resume address.');
    await row.update({
      resume: url.href,
      owner,
      due: row.decision ? new Date() : null,
      attempts: 0
    }, {
      transaction
    });
    return {
      accepted: true
    };
  })));
  router.patch(['/orders/:id/status', '/users/:id/status'], async (req, res) => res.json(await callback(req, async (row, transaction) => {
    const kind = req.path.startsWith('/orders/') ? 'order' : 'user';
    if (row.kind !== kind || row.record !== Number(req.params.id) || row.owner !== String(req.body.owner)) fail(409, 'Workflow mismatch.');
    if (row.result === req.body.status && row.result) return {
      status: row.result
    };
    const record = await (kind === 'order' ? Order : Actor).findByPk(row.record, {
      transaction,
      lock: true
    });
    const status = nextStatus(row.stage, row.decision, record.quantity);
    if (record.status !== row.stage || status !== req.body.status) fail(409, 'Stale or invalid transition.');
    await record.update({
      status
    }, {
      transaction
    });
    await row.update({
      result: status,
      due: null
    }, {
      transaction
    });
    if (status === 'PENDING_CFO') await review(kind, row.record, status, row.label, transaction);else {
      const recipients = kind === 'order' ? [record.requester] : [record.manager];
      if (status === 'ACTIVE') recipients.push(record.id);
      if (row.stage === 'PENDING_CFO') recipients.push((await Review.findOne({
        where: {
          kind,
          record: row.record,
          stage: 'PENDING_MANAGER'
        },
        transaction
      })).actor);
      await Notice.bulkCreate([...new Set(recipients)].map(actor => ({
        actor,
        message: row.label + ' · ' + status
      })), {
        transaction
      });
    }
    return {
      status
    };
  })));
  async function deliver() {
    const job = await db.transaction(async transaction => {
      const row = await Review.findOne({
        where: {
          result: null,
          due: {
            [Op.lte]: new Date()
          }
        },
        order: [['due', 'ASC']],
        lock: true,
        skipLocked: true,
        transaction
      });
      if (!row) return;
      // If a consumed wait never committed its callback, recover the accepted decision in a fresh execution.
      if (row.resume && row.attempts >= 4) await row.update({
        owner: null,
        resume: null,
        token: randomUUID(),
        attempts: 0
      }, {
        transaction
      });
      await row.update({
        attempts: row.attempts + 1,
        due: new Date(Date.now() + Math.min(60000, 2000 * 2 ** Math.min(row.attempts, 5)))
      }, {
        transaction
      });
      return row.toJSON();
    });
    if (!job) return;
    const record = await (job.kind === 'order' ? Order : Actor).findByPk(job.record);
    const endpoint = job.resume || origin + '/webhook/' + (job.kind === 'order' ? 'order-created' : 'user-onboard');
    const payload = job.kind === 'order' ? {
      order_id: record.id,
      item_name: record.product,
      supplier_name: record.supplier,
      quantity: record.quantity,
      requested_by: record.requester
    } : {
      user_id: record.id,
      full_name: record.name,
      email: record.email,
      role: record.role,
      submitted_by: record.manager
    };
    const response = await fetchImpl(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Lab-Key': env.LAB6_WORKFLOW_KEY
      },
      body: JSON.stringify({
        ...payload,
        event_id: job.id,
        id: job.record,
        status: record.status,
        stage: job.stage,
        decision: job.decision,
        token: job.token
      }),
      signal: AbortSignal.timeout(5000)
    });
    if (!response.ok) throw new Error('Workflow delivery returned ' + response.status);
  }
  return {
    router,
    createOrder,
    deliver
  };
}
