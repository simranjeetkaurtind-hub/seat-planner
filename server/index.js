import {createApp} from './app.js';

const server = createApp();
const port = Number(process.env.PORT) || 3000;
server.listen(port, '0.0.0.0', () => console.log(`Seat planner on ${port}`));
process.on('SIGTERM', () => server.close(() => process.exit(0)));
