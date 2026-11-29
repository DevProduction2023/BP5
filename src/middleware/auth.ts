import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import { env } from '../config/env';

export interface AuthRequest extends Request {
  user?: {
    userId: string;
    email: string;
  };
}

export const verifyGLT = (req: AuthRequest, res: Response, next: NextFunction) => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Missing or invalid token format' });
  }

  const token = authHeader.split(' ')[1];

  try {
    const payload = jwt.verify(token, env.PLATFORM_JWT_SECRET) as { sub: string; email: string };
    req.user = {
      userId: payload.sub,
      email: payload.email,
    };
    next();
  } catch (error) {
    return res.status(403).json({ error: 'Invalid or expired Game Launch Token' });
  }
};

export const verifySocketGLT = (socket: any, next: (err?: Error) => void) => {
  const token = socket.handshake.auth?.token || socket.handshake.query?.token;
  
  if (!token) {
    return next(new Error('Authentication error: Missing token'));
  }

  try {
    const payload = jwt.verify(token, env.PLATFORM_JWT_SECRET) as { sub: string; email: string };
    socket.user = {
      userId: payload.sub,
      email: payload.email,
    };
    next();
  } catch (error) {
    return next(new Error('Authentication error: Invalid or expired token'));
  }
};
