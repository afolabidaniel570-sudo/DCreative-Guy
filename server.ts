import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MAX_STORED_INQUIRIES = 100;

interface InquiryRecord {
  id: string;
  name: string;
  email: string;
  projectType: string;
  budget: string;
  message: string;
  createdAt: string;
  deliveredTo: string;
}

async function startServer() {
  const app = express();
  const PORT = Number(process.env.PORT) || 3000;
  const RECIPIENT_EMAIL = process.env.NOTIFICATION_EMAIL || 'afolabidaniel570@gmail.com';
  const distDir = path.resolve(__dirname, 'dist');
  const distIndexPath = path.join(distDir, 'index.html');

  app.disable('x-powered-by');
  app.use(express.json({ limit: '32kb' }));

  // Bounded in-memory log for inquiry receipts (never exposed publicly)
  const inquiries: InquiryRecord[] = [];

  app.get('/api/health', (_req, res) => {
    res.status(200).json({ ok: true });
  });

  // API Route: Validate & dispatch project inquiry receipt
  app.post('/api/inquiry', (req, res) => {
    try {
      const body = req.body && typeof req.body === 'object' ? req.body : {};
      const rawName = typeof body.name === 'string' ? body.name.trim() : '';
      const rawEmail = typeof body.email === 'string' ? body.email.trim() : '';
      const rawProjectType =
        typeof body.projectType === 'string' && body.projectType.trim()
          ? body.projectType.trim().slice(0, 120)
          : 'Creative Design Commission';
      const rawBudget =
        typeof body.budget === 'string' && body.budget.trim()
          ? body.budget.trim().slice(0, 120)
          : 'Flexible';
      const rawMessage = typeof body.message === 'string' ? body.message.trim() : '';

      if (!rawName || rawName.length > 120 || !EMAIL_REGEX.test(rawEmail) || rawEmail.length > 180 || !rawMessage || rawMessage.length > 4000) {
        return res.status(400).json({
          success: false,
          error: 'Please provide a valid name, email address, and project message.',
        });
      }

      const inquiryRecord: InquiryRecord = {
        id: `INQ-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        name: rawName,
        email: rawEmail,
        projectType: rawProjectType,
        budget: rawBudget,
        message: rawMessage,
        createdAt: new Date().toISOString(),
        deliveredTo: RECIPIENT_EMAIL,
      };

      inquiries.unshift(inquiryRecord);
      if (inquiries.length > MAX_STORED_INQUIRIES) {
        inquiries.length = MAX_STORED_INQUIRIES;
      }

      const mailSubject = encodeURIComponent(
        `[Portfolio Inquiry] ${inquiryRecord.projectType} from ${inquiryRecord.name}`
      );
      const mailBody = encodeURIComponent(
        `Hello Afolabi,\n\nNew project inquiry submitted:\n\nName: ${inquiryRecord.name}\nEmail: ${inquiryRecord.email}\nCategory: ${inquiryRecord.projectType}\nBudget: ${inquiryRecord.budget}\nSubmitted: ${inquiryRecord.createdAt}\n\nMessage:\n${inquiryRecord.message}`
      );
      const directMailtoUrl = `mailto:${RECIPIENT_EMAIL}?subject=${mailSubject}&body=${mailBody}`;

      return res.status(200).json({
        success: true,
        message: `Your inquiry has been processed for ${RECIPIENT_EMAIL}`,
        inquiryId: inquiryRecord.id,
        mailtoUrl: directMailtoUrl,
      });
    } catch (err) {
      console.error('[Inquiry Error]:', err);
      return res.status(500).json({
        success: false,
        error: 'Internal server error while processing inquiry.',
      });
    }
  });

  const isDev =
    process.env.NODE_ENV !== 'production' && process.env.npm_lifecycle_event !== 'start';

  if (isDev) {
    try {
      const { createServer: createViteServer } = await import('vite');
      const vite = await createViteServer({
        server: { middlewareMode: true },
        appType: 'spa',
      });
      app.use(vite.middlewares);
    } catch (err) {
      if (fs.existsSync(distIndexPath)) {
        mountProductionStatic(app, distDir, distIndexPath);
      } else {
        throw err;
      }
    }
  } else {
    mountProductionStatic(app, distDir, distIndexPath);
  }

  const server = app.listen(PORT, '0.0.0.0', () => {
    console.log(`[Portfolio Server] Listening on http://0.0.0.0:${PORT}`);
  });

  const shutdown = () => {
    server.close(() => {
      process.exit(0);
    });
  };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}

function mountProductionStatic(
  app: express.Express,
  distDir: string,
  distIndexPath: string
) {
  app.use(
    express.static(distDir, {
      index: false,
      maxAge: '7d',
      setHeaders: (res, filePath) => {
        if (filePath.endsWith('.html')) {
          res.setHeader('Cache-Control', 'no-cache');
        }
      },
    })
  );

  app.get('*', (req, res) => {
    // Return 404 for missing static asset requests rather than serving HTML
    if (path.extname(req.path)) {
      return res.status(404).end();
    }
    if (!fs.existsSync(distIndexPath)) {
      return res.status(503).send('Application bundle is not built yet.');
    }
    res.setHeader('Cache-Control', 'no-cache');
    return res.sendFile(distIndexPath);
  });
}

startServer().catch((err) => {
  console.error('[Portfolio Server] Failed to start:', err);
  process.exit(1);
});
