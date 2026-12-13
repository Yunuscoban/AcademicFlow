const { existsSync } = require('node:fs');
const { resolve, join } = require('node:path');
const { createApp } = require('./app');
const { readAuthConfig } = require('./config/auth');
const { createDatabase } = require('./config/database');
const { defineFeedback } = require('./models/feedback');
const { defineMeeting } = require('./models/meeting');
const { defineNotification } = require('./models/notification');
const { defineProject } = require('./models/project');
const { defineUser } = require('./models/user');
const { createDashboardService } = require('./services/dashboard.service');
const { createFeedbackService } = require('./services/feedback.service');
const { createMeetingService } = require('./services/meeting.service');
const { createNotificationService } = require('./services/notification.service');
const { createProjectService } = require('./services/project.service');

function start() {
  const database = createDatabase();
  const port = Number(process.env.PORT ?? 3000);
  const host = process.env.HOST ?? '127.0.0.1';

  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('PORT must be an integer between 1 and 65535.');
  }

  const frontendDirectory = resolve(__dirname, '../../frontend/dist');
  const localHttp = process.env.LOCAL_HTTP === 'true'
    || (process.env.LOCAL_HTTP === undefined && process.env.NODE_ENV !== 'production' && host === '127.0.0.1');
  const User = defineUser(database);
  const Project = defineProject(database, User);
  const Meeting = defineMeeting(database, Project);
  const Feedback = defineFeedback(database, Project, User);
  const Notification = defineNotification(database, { User, Project, Meeting, Feedback });
  const notifications = createNotificationService({ Notification, User });
  const app = createApp({
    database,
    frontendDirectory: existsSync(join(frontendDirectory, 'index.html'))
      ? frontendDirectory
      : undefined,
    localHttp,
    auth: { User, config: readAuthConfig(localHttp) },
    projects: createProjectService(Project, User, Meeting, Feedback, notifications),
    meetings: createMeetingService({ Meeting, Project, User, notifications }),
    feedback: createFeedbackService({ Feedback, Project, User, notifications }),
    dashboard: createDashboardService(database),
    notifications,
  });

  const server = app.listen(port, host, () => {
    console.info(`AcademicFlow API listening on ${host}:${port}.`);
  });

  server.on('error', (error) => {
    console.error(`API listener failed (${error.code ?? 'UNKNOWN'}).`);
    process.exitCode = 1;
  });

  function stop() {
    server.close(async () => {
      try {
        await database.close();
      } catch {
        console.error('Could not close the database connection.');
        process.exitCode = 1;
      }
    });
  }

  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);
}

try {
  start();
} catch (error) {
  console.error(`Application startup failed: ${error.message}`);
  process.exitCode = 1;
}
