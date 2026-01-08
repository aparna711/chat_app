import dotenv from 'dotenv';
import { ObjectId } from 'mongodb';
import express from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { Server } from 'socket.io';
import cors from 'cors';
import crypto from 'crypto';
import rateLimit from 'express-rate-limit';
import { v4 as uuidv4 } from 'uuid';
import { 
    storeRefreshToken, getRefreshToken, deleteRefreshToken,
    connectToDatabase, saveMessage, getMessages, getUsersInRoom, 
    getAllActiveRooms, createRoom, createUser, getUserByEmail, 
    getUserById, login, updateRoomParticipants,
    updateUserOnlineStatus, removeUserBySocketId, 
    getRoomByName, getRoomByRoomId, getOnlineUsers
} from './a_backend_mongo.js';

// Load environment variables
dotenv.config();

const app = express();
const PORT = process.env.PORT || 9698;
const JWT_ACCESS_TOKEN = process.env.JWT_ACCESS_TOKEN || 'your-super-secret-jwt-key-change-this';

// ============ MIDDLEWARE SETUP ============
app.use(cors({ 
    origin: "*", 
    methods: ["GET", "POST", "PUT", "DELETE", "OPTIONS"], 
    allowedHeaders: ["Content-Type", "Authorization"] 
}));
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Add CORS headers middleware
app.use((req, res, next) => {
    res.header('Access-Control-Allow-Origin', '*');
    res.header('Access-Control-Allow-Headers', 'Origin, X-Requested-With, Content-Type, Accept, Authorization');
    res.header('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
    next();
});

// ============ RATE LIMITING ============
const apiLimiter = rateLimit({
    windowMs: 15 * 60 * 1000, // 15 minutes
    max: 100, // Limit each IP to 100 requests per windowMs
    message: { success: false, message: 'Too many requests, please try again later.' }
});

// Apply rate limiting to sensitive endpoints
app.use('/api/login', apiLimiter);
app.use('/api/register', apiLimiter);
app.use('/api/messages', apiLimiter);

// ============ AUTHENTICATION MIDDLEWARE ============
const authenticateToken = (req, res, next) => {
    const authHeader = req.headers['authorization'];
    const token = authHeader && authHeader.split(' ')[1];
    
    if (!token) {
        return res.status(401).json({ success: false, message: 'Access token required' });
    }
    
    jwt.verify(token, JWT_ACCESS_TOKEN, (err, user) => {
        if (err) {
            console.log("JWT verification failed:", err.message);
            return res.status(403).json({ success: false, message: 'Invalid token' });
        }
        req.user = user;
        next();
    });
};

// ============ HEALTH CHECK ============
app.get('/health', (req, res) => {
    res.status(200).json({ 
        status: 'healthy', 
        timestamp: new Date().toISOString(),
        uptime: process.uptime()
    });
});

// ============ API ROUTES ============

// Basic route
app.get('/re', (req, res) => { res.send("hi"); });

// User Registration
// function generateId() {
//   return `user_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
// }
app.post('/api/register', async (req, res) => {
    try {
        const { username, email, password } = req.body;
        const existing = await getUserByEmail(email);
        
        if (existing) {
            return res.status(400).json({ success: false, message: "Email already registered" });
        }
        const user_id =  uuidv4();;
        const hashedPassword = await bcrypt.hash(password, 10);
        const result = await createUser({ 
            user_id,
            username, 
            email, 
            password: hashedPassword, 
            createdAt: new Date(), 
            isOnline: false 
        });
        
        res.status(201).json({ success: true, userId: result.insertedId.toString() });
    } catch (error) {
        console.error('Register error:', error);
        res.status(500).json({ success: false, message: error.message });
    }
});







// // Check if Room Exists - FIXED VERSION
// app.get('/api/rooms/exists/:roomName', authenticateToken, async (req, res) => {
//     try {
//         const { roomName } = req.params;
//         console.log(`🔍 Checking if room exists: ${roomName}`);
        
//         const room = await getRoomByName(roomName);
        
//         if (room) {
//             console.log(`✅ Room exists: ${roomName}`);
//             res.json({ 
//                 exists: true, 
//                 room: {
//                     id: room._id,
//                     name: room.name,
//                     isGroup: room.isGroup || false,
//                     participants: room.participants || [],
//                     createdAt: room.createdAt
//                 }
//             });
//         } else {
//             console.log(`❌ Room not found: ${roomName}`);
//             res.status(404).json({ 
//                 exists: false,
//                 message: 'Room not found'
//             });
//         }
//     } catch (error) {
//         console.error('❌ Room check error:', error);
//         res.status(500).json({ 
//             success: false, 
//             message: 'Server error',
//             error: error.message 
//         });
//     }
// });
// // User Login
// app.post('/api/login', async (req, res) => {
//     try {
//         const { email, password } = req.body;
//         const user = await login(email, password);
        
//         if (user) {
//             const accessToken = jwt.sign(
//                 { userId: user._id.toString(), username: user.username, email: user.email }, 
//                 JWT_ACCESS_TOKEN, 
//                 { expiresIn: '15m' }
//             );
            
//             const refreshToken = crypto.randomBytes(64).toString('hex');
//             const refreshTokenExpiry = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000); // 7 days
            
//             await storeRefreshToken({
//                 userId: user._id.toString(),
//                 refreshToken: refreshToken,
//                 expiresAt: refreshTokenExpiry
//             });
            
//             res.status(200).json({ 
//                 success: true,
//                 user: { 
//                     ...user, 
//                     accessToken, 
//                     refreshToken 
//                 } 
//             });
//         } else {
//             res.status(401).json({ success: false, message: "Invalid credentials" });
//         }
//     } catch (error) {
//         console.error('Login error:', error);
//         res.status(500).json({ success: false, message: error.message });
//     }
// });

// // Refresh Token
// app.post('/api/refresh-token', async (req, res) => {
//     try {
//         const { refreshToken } = req.body;
//         if (!refreshToken) {
//             return res.status(401).json({ success: false, message: 'Refresh token required' });
//         }
        
//         const tokenData = await getRefreshToken(refreshToken);
//         if (!tokenData || new Date() > tokenData.expiresAt) {
//             return res.status(403).json({ success: false, message: 'Invalid refresh token' });
//         }
        
//         const user = await getUserById(tokenData.userId);
//         if (!user) {
//             return res.status(404).json({ success: false, message: 'User not found' });
//         }
        
//         const newAccessToken = jwt.sign(
//             { userId: user._id.toString(), username: user.username, email: user.email }, 
//             JWT_ACCESS_TOKEN, 
//             { expiresIn: '15m' }
//         );
        
//         res.json({ 
//             success: true, 
//             accessToken: newAccessToken,
//             refreshToken: refreshToken
//         });
//     } catch (error) {
//         console.error('Refresh token error:', error);
//         res.status(500).json({ success: false, message: 'Server error' });
//     }
// });

// // Logout
// app.post('/api/logout', async (req, res) => {
//     try {
//         const { refreshToken } = req.body;
//         if (refreshToken) {
//             await deleteRefreshToken(refreshToken);
//         }
//         res.json({ success: true, message: 'Logged out successfully' });
//     } catch (error) {
//         console.error('Logout error:', error);
//         res.status(500).json({ success: false, message: 'Server error' });
//     }
// });

// // Get User by ID
// app.get('/api/users/:id', authenticateToken, async (req, res) => {
//     try {
//         const userId = req.params.id;
//         if (userId !== req.user.userId) {
//             return res.status(403).json({ success: false, message: "Unauthorized" });
//         }
        
//         if (!ObjectId.isValid(userId)) {
//             return res.status(400).json({ success: false, message: "Invalid ID format" });
//         }
        
//         const user = await getUserById(userId);
//         if (user) {
//             const { password, ...safeUser } = user;
//             res.status(200).json(safeUser);
//         } else {
//             res.status(404).json({ success: false, message: "User not found" });
//         }
//     } catch (error) {
//         console.error('Error fetching user:', error);
//         res.status(500).json({ success: false, message: "Internal Server Error" });
//     }
// });

// // Get User by Username
// app.get('/api/users/username/:username', authenticateToken, async (req, res) => {
//     try {
//         const { username } = req.params;
//         const database = await connectToDatabase();
//         const user = await database.collection('users').findOne({ 
//             username: new RegExp(`^${username}$`, 'i') 
//         });
        
//         if (user) {
//             const { password, ...safeUser } = user;
//             res.json(safeUser);
//         } else {
//             res.status(404).json({ success: false, message: 'User not found' });
//         }
//     } catch (error) {
//         console.error('User search error:', error);
//         res.status(500).json({ success: false, message: 'Server error' });
//     }
// });

// // Validate Token
// app.post('/api/validate-token', authenticateToken, (req, res) => {
//     res.json({ success: true, user: req.user });
// });

// // Get Messages for Room
// app.get('/api/messages/:room', authenticateToken, async (req, res) => {
//     try {
//         const { room } = req.params;
//         const userId = req.user.userId;
        
//         console.log(`🔍 DEBUG: Fetching messages for room: "${room}"`);
//         console.log(`🔍 DEBUG: Requesting user ID: ${userId}`);
        
//         // Check if user has access to this room
//         if (room.includes('_')) {
//             const roomParts = room.split('_');
//             console.log(`🔍 DEBUG: Private room parts:`, roomParts);
            
//             if (!roomParts.includes(userId)) {
//                 console.log(`🚫 ACCESS DENIED: User ${userId} not in room ${room}`);
//                 return res.status(403).json({ 
//                     success: false, 
//                     message: "Access denied to private chat" 
//                 });
//             }
//         }
        
//         // Fetch messages from database
//         console.log(`🔍 DEBUG: Calling getMessages("${room}")`);
//         const messages = await getMessages(room);
        
//         console.log(`🔍 DEBUG: Found ${messages.length} raw messages`);
        
//         // Format messages for frontend
//         const formattedMessages = messages.map(msg => ({
//             id: msg._id?.toString(),
//             senderId: msg.senderId?.toString(),
//             username: msg.username,
//             text: msg.text,
//             timestamp: msg.timestamp,
//             room: msg.room,
//             isPrivate: msg.isPrivate || false
//         }));
        
//         console.log(`✅ DEBUG: Returning ${formattedMessages.length} formatted messages`);
//         res.status(200).json(formattedMessages);
//     } catch (error) {
//         console.error('❌ ERROR in /api/messages/:', error);
//         res.status(500).json({ 
//             success: false, 
//             message: "Could not load messages",
//             error: error.message 
//         });
//     }
// });

// // Paginated Messages
// app.get('/api/messages/:room/paginated', authenticateToken, async (req, res) => {
//     try {
//         const { room } = req.params;
//         const { page = 1, limit = 50 } = req.query;
//         const skip = (page - 1) * limit;
        
//         const database = await connectToDatabase();
//         const messages = await database.collection('messages')
//             .find({ room })
//             .sort({ timestamp: -1 })
//             .skip(skip)
//             .limit(parseInt(limit))
//             .toArray();
            
//         const total = await database.collection('messages')
//             .countDocuments({ room });
            
//         res.json({
//             messages: messages.reverse(), // Return in chronological order
//             pagination: {
//                 page: parseInt(page),
//                 limit: parseInt(limit),
//                 total,
//                 pages: Math.ceil(total / limit)
//             }
//         });
//     } catch (error) {
//         console.error('Paginated messages error:', error);
//         res.status(500).json({ success: false, message: 'Server error' });
//     }
// });

// // Get Online Users
// app.get('/api/online-users', authenticateToken, async (req, res) => {
//     try {
//         const users = await getOnlineUsers();
//         res.status(200).json(users);
//     } catch (error) {
//         console.error('Error fetching online users:', error);
//         res.status(500).json({ success: false, message: "Could not load online users" });
//     }
// });

// // Get Room by ID
// app.get('/api/rooms/:roomId', async (req, res) => {
//     try {
//         const { roomId } = req.params;
//         const room = await getRoomByRoomId(roomId);
        
//         if (!room) {
//             return res.status(404).json({ message: "Room not found" });
//         }

//         res.json({
//             id: room._id,
//             isGroup: room.isGroup || false,
//             participants: room.participants || [], 
//             name: room.name || "Chat"
//         });
//     } catch (error) {
//         console.error(error);
//         res.status(500).json({ error: "Invalid ID format or Server Error" });
//     }
// });

// // Check if Room Exists
// app.get('/api/rooms/exists/:roomName', authenticateToken, async (req, res) => {
//     try {
//         const { roomName } = req.params;
//         const room = await getRoomByName(roomName);
        
//         if (room) {
//             res.json({ exists: true, room });
//         } else {
//             res.status(404).json({ exists: false });
//         }
//     } catch (error) {
//         console.error('Room check error:', error);
//         res.status(500).json({ success: false, message: 'Server error' });
//     }
// });

// // Create Group Room
// app.post('/api/rooms/create-group', authenticateToken, async (req, res) => {
//     try {
//         const { roomName, participants } = req.body;
//         const userId = req.user.userId;
        
//         if (!roomName || !participants || !Array.isArray(participants)) {
//             return res.status(400).json({ success: false, message: 'Invalid data' });
//         }
        
//         const roomData = {
//             name: roomName,
//             isGroup: true,
//             participants: [userId, ...participants],
//             createdBy: userId,
//             createdAt: new Date(),
//             isActive: true,
//             admins: [userId]
//         };
        
//         const result = await createRoom(roomData);
//         res.json({ success: true, room: result });
//     } catch (error) {
//         console.error('Group creation error:', error);
//         res.status(500).json({ success: false, message: error.message });
//     }
// });

// // Get Recent Conversations
// app.get('/api/conversations', authenticateToken, async (req, res) => {
//     try {
//         const userId = req.user.userId;
//         const database = await connectToDatabase();
        
//         // Get rooms where user is a participant
//         const userRooms = await database.collection('rooms')
//             .find({ participants: userId })
//             .toArray();
        
//         // Get last message for each room
//         const conversations = await Promise.all(
//             userRooms.map(async (room) => {
//                 const lastMessage = await database.collection('messages')
//                     .find({ room: room.name })
//                     .sort({ timestamp: -1 })
//                     .limit(1)
//                     .toArray();
                
//                 return {
//                     roomId: room._id,
//                     roomName: room.name,
//                     isGroup: room.isGroup || false,
//                     lastMessage: lastMessage[0] || null,
//                     unreadCount: 0,
//                     participants: room.participants || []
//                 };
//             })
//         );
        
//         res.json(conversations);
//     } catch (error) {
//         console.error('Conversations error:', error);
//         res.status(500).json({ success: false, message: 'Server error' });
//     }
// });





// ============ API ROUTES ============

// Basic route
app.get('/re', (req, res) => { res.send("hi"); });

// Health check
app.get('/health', (req, res) => {
    res.status(200).json({ 
        status: 'healthy', 
        timestamp: new Date().toISOString(),
        uptime: process.uptime()
    });
});

// User Registration
app.post('/api/register', async (req, res) => {
    try {
        const { username, email, password } = req.body;
        const existing = await getUserByEmail(email);
        
        if (existing) {
            return res.status(400).json({ success: false, message: "Email already registered" });
        }
        
        const hashedPassword = await bcrypt.hash(password, 10);
        const result = await createUser({ 
            username, 
            email, 
            password: hashedPassword, 
            createdAt: new Date(), 
            isOnline: false 
        });
        
        res.status(201).json({ success: true, userId: result.insertedId.toString() });
    } catch (error) {
        console.error('Register error:', error);
        res.status(500).json({ success: false, message: error.message });
    }
});

// User Login
app.post('/api/login', async (req, res) => {
    try {
        const { email, password } = req.body;
        const user = await login(email, password);
        
        if (user) {
            const accessToken = jwt.sign(
                { userId: user._id.toString(), username: user.username, email: user.email }, 
                JWT_ACCESS_TOKEN, 
                { expiresIn: '15m' }
            );
            
            const refreshToken = crypto.randomBytes(64).toString('hex');
            const refreshTokenExpiry = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000); // 7 days
            
            await storeRefreshToken({
                userId: user._id.toString(),
                refreshToken: refreshToken,
                expiresAt: refreshTokenExpiry
            });
            
            res.status(200).json({ 
                success: true,
                user: { 
                    ...user, 
                    accessToken, 
                    refreshToken 
                } 
            });
        } else {
            res.status(401).json({ success: false, message: "Invalid credentials" });
        }
    } catch (error) {
        console.error('Login error:', error);
        res.status(500).json({ success: false, message: error.message });
    }
});

// Refresh Token
app.post('/api/refresh-token', async (req, res) => {
    try {
        const { refreshToken } = req.body;
        if (!refreshToken) {
            return res.status(401).json({ success: false, message: 'Refresh token required' });
        }
        
        const tokenData = await getRefreshToken(refreshToken);
        if (!tokenData || new Date() > tokenData.expiresAt) {
            return res.status(403).json({ success: false, message: 'Invalid refresh token' });
        }
        
        const user = await getUserById(tokenData.userId);
        if (!user) {
            return res.status(404).json({ success: false, message: 'User not found' });
        }
        
        const newAccessToken = jwt.sign(
            { userId: user._id.toString(), username: user.username, email: user.email }, 
            JWT_ACCESS_TOKEN, 
            { expiresIn: '15m' }
        );
        
        res.json({ 
            success: true, 
            accessToken: newAccessToken,
            refreshToken: refreshToken
        });
    } catch (error) {
        console.error('Refresh token error:', error);
        res.status(500).json({ success: false, message: 'Server error' });
    }
});

// Logout
app.post('/api/logout', async (req, res) => {
    try {
        const { refreshToken } = req.body;
        if (refreshToken) {
            await deleteRefreshToken(refreshToken);
        }
        res.json({ success: true, message: 'Logged out successfully' });
    } catch (error) {
        console.error('Logout error:', error);
        res.status(500).json({ success: false, message: 'Server error' });
    }
});

// Get User by ID
app.get('/api/users/:id', authenticateToken, async (req, res) => {
    try {
        const userId = req.params.id;
        if (userId !== req.user.userId) {
            return res.status(403).json({ success: false, message: "Unauthorized" });
        }
        
        if (!ObjectId.isValid(userId)) {
            return res.status(400).json({ success: false, message: "Invalid ID format" });
        }
        
        const user = await getUserById(userId);
        if (user) {
            const { password, ...safeUser } = user;
            res.status(200).json(safeUser);
        } else {
            res.status(404).json({ success: false, message: "User not found" });
        }
    } catch (error) {
        console.error('Error fetching user:', error);
        res.status(500).json({ success: false, message: "Internal Server Error" });
    }
});

// Get User by Username
app.get('/api/users/username/:username', authenticateToken, async (req, res) => {
    try {
        const { username } = req.params;
        const database = await connectToDatabase();
        const user = await database.collection('users').findOne({ 
            username: new RegExp(`^${username}$`, 'i') 
        });
        
        if (user) {
            const { password, ...safeUser } = user;
            res.json(safeUser);
        } else {
            res.status(404).json({ success: false, message: 'User not found' });
        }
    } catch (error) {
        console.error('User search error:', error);
        res.status(500).json({ success: false, message: 'Server error' });
    }
});

// Get All Users (NEW ENDPOINT)
app.get('/api/users/all', authenticateToken, async (req, res) => {
    try {
        const database = await connectToDatabase();
        const users = await database.collection('users')
            .find({})
            .project({ password: 0, socketId: 0 })
            .toArray();
        
        res.json(users);
    } catch (error) {
        console.error('Get all users error:', error);
        res.status(500).json({ success: false, message: 'Server error' });
    }
});

// Validate Token
app.post('/api/validate-token', authenticateToken, (req, res) => {
    res.json({ success: true, user: req.user });
});

// Get Messages for Room (FIXED)
app.get('/api/messages/:room', authenticateToken, async (req, res) => {
    try {
        const { room } = req.params;
        const userId = req.user.userId;
        
        console.log(`🔍 API: Fetching messages for room: "${room}"`);
        
        // Check if user has access to this room
        if (room.includes('_')) {
            const roomParts = room.split('_');
            if (!roomParts.includes(userId)) {
                return res.status(403).json({ 
                    success: false, 
                    message: "Access denied to private chat" 
                });
            }
        }
        
        // Fetch messages
        const messages = await getMessages(room);
        
        const formattedMessages = messages.map(msg => ({
            id: msg._id?.toString(),
            senderId: msg.senderId?.toString(),
            username: msg.username,
            text: msg.text,
            timestamp: msg.timestamp,
            room: msg.room,
            isPrivate: msg.isPrivate || false
        }));
        
        res.status(200).json(formattedMessages);
    } catch (error) {
        console.error('❌ API Messages error:', error);
        res.status(500).json({ 
            success: false, 
            message: "Could not load messages",
            error: error.message 
        });
    }
});

// Get Online Users
app.get('/api/online-users', authenticateToken, async (req, res) => {
    try {
        const users = await getOnlineUsers();
        console.log("Get Online Users");
        console.log(users);
        res.status(200).json(users);
    } catch (error) {
        console.error('Error fetching online users:', error);
        res.status(500).json({ success: false, message: "Could not load online users" });
    }
});

// Get Room by ID
app.get('/api/rooms/:roomId', authenticateToken, async (req, res) => {
    try {
        const { roomId } = req.params;
        const room = await getRoomByRoomId(roomId);
        
        if (!room) {
            return res.status(404).json({ success: false, message: "Room not found" });
        }

        res.json({
            id: room._id,
            isGroup: room.isGroup || false,
            participants: room.participants || [], 
            name: room.name || "Chat"
        });
    } catch (error) {
        console.error(error);
        res.status(500).json({ success: false, message: "Server error" });
    }
});

// Check if Room Exists (FIXED - THIS WAS MISSING)
// Check if Room Exists - FIXED VERSION
// app.get('/api/rooms/exists/:roomName', authenticateToken, async (req, res) => {
//     try {
//         const { roomName } = req.params;
//         console.log(`🔍 Checking if room exists: ${roomName}`);
        
//         const room = await getRoomByName(roomName);
        
//         if (room) {
//             console.log(`✅ Room exists: ${roomName}`);
//             res.json({ 
//                 exists: true, 
//                 room: {
//                     id: room._id,
//                     name: room.name,
//                     isGroup: room.isGroup || false,
//                     participants: room.participants || [],
//                     createdAt: room.createdAt
//                 }
//             });
//         } else {
//             console.log(`❌ Room not found: ${roomName}`);
//             res.status(404).json({ 
//                 exists: false,
//                 message: 'Room not found'
//             });
//         }
//     } catch (error) {
//         console.error('❌ Room check error:', error);
//         res.status(500).json({ 
//             success: false, 
//             message: 'Server error',
//             error: error.message 
//         });
//     }
// });
// Check if Room Exists - FIXED VERSION
app.get('/api/rooms/exists/:roomName', authenticateToken, async (req, res) => {


     
      
     
    try {
        const { roomName } = req.query;
        console.log(`🔍 Checking if room exists: ${roomName}`);
        console.log(roomName);
        const decodedRoomName = decodeURIComponent(decodedRoomName);
        const room = await getRoomByName(decodedRoomName);
        console.log("Room:", room);
        console.log('...............jjjjjjjjjjjjjjjj...........................');
        console.log(room);
        if (room) {
            console.log(`✅ Room exists: ${decodedRoomName}`);
            res.json({ 
                exists: true, 
                room: {
                    id: room._id,
                    name: room.name,
                    isGroup: room.isGroup || false,
                    participants: room.participants || [],
                    createdAt: room.createdAt
                }
            });
        } else {
            console.log(`❌ Room not found: ${decodedRoomName}`);
            res.status(404).json({ 
                exists: false,
                message: 'Room not found'
            });
        }
    } catch (error) {
        console.error('❌ Room check error:', error);
        res.status(500).json({ 
            success: false, 
            message: 'Server error',
            error: error.message 
        });
    }
});
// Create Group Room
app.post('/api/rooms/create-group', authenticateToken, async (req, res) => {
    try {
        const { roomName, participants } = req.body;
        const userId = req.user.userId;
        
        if (!roomName || !participants || !Array.isArray(participants)) {
            return res.status(400).json({ success: false, message: 'Invalid data' });
        }
        
        const roomData = {
            name: roomName,
            isGroup: true,
            participants: [userId, ...participants],
            createdBy: userId,
            createdAt: new Date(),
            isActive: true,
            admins: [userId]
        };
        
        const result = await createRoom(roomData);
        res.json({ success: true, room: result });
    } catch (error) {
        console.error('Group creation error:', error);
        res.status(500).json({ success: false, message: error.message });
    }
});

// Get Recent Conversations
app.get('/api/conversations', authenticateToken, async (req, res) => {
    try {
        const userId = req.user.userId;
        const database = await connectToDatabase();
        
        const userRooms = await database.collection('rooms')
            .find({ participants: userId })
            .toArray();
        
        const conversations = await Promise.all(
            userRooms.map(async (room) => {
                const lastMessage = await database.collection('messages')
                    .find({ room: room.name })
                    .sort({ timestamp: -1 })
                    .limit(1)
                    .toArray();
                
                return {
                    roomId: room._id,
                    roomName: room.name,
                    isGroup: room.isGroup || false,
                    lastMessage: lastMessage[0] || null,
                    unreadCount: 0,
                    participants: room.participants || []
                };
            })
        );
        
        res.json(conversations);
    } catch (error) {
        console.error('Conversations error:', error);
        res.status(500).json({ success: false, message: 'Server error' });
    }
});

// ============ FALLBACK ROUTES ============

// Serve static files if needed (adjust path as needed)
app.use(express.static('public'));

// Catch-all for undefined routes
app.use((req, res) => {
    res.status(404).json({ 
        success: false, 
        message: 'Endpoint not found',
        requestedPath: req.originalUrl,
        availableEndpoints: [
            '/api/login',
            '/api/register', 
            '/api/rooms/exists/:roomName',
            '/api/messages/:room',
            '/api/online-users',
            '/api/users/all'
        ]
    });
});

// ============ ERROR HANDLING MIDDLEWARE ============
// app.use((err, req, res, next) => {
//     console.error('Unhandled error:', err);
//     res.status(500).json({ 
//         success: false, 
//         message: 'Internal server error',
//         ...(process.env.NODE_ENV === 'development' && { error: err.message })
//     });
// });

// Handle 404 routes
// app.use((req, res) => {
//     res.status(404).json({ success: false, message: 'Endpoint not found' });
// });

// ============ SERVER INITIALIZATION ============
const expressServer = app.listen(PORT, '0.0.0.0', async () => {
    console.log(`🚀 Server running on port ${PORT}`);
    console.log(`📡 Socket.IO server ready`);
    console.log(`🌐 Health check: http://localhost:${PORT}/health`);
    
    try {
        await connectToDatabase();
        console.log('✅ Database connected');
        
        // Initialize collections if they don't exist
        const db = await connectToDatabase();
        const collections = await db.listCollections().toArray();
        const collectionNames = collections.map(c => c.name);
        
        if (!collectionNames.includes('messages')) {
            await db.createCollection('messages');
            console.log('📝 Created messages collection');
        }
        
        if (!collectionNames.includes('rooms')) {
            await db.createCollection('rooms');
            console.log('🏠 Created rooms collection');
        }
        
        if (!collectionNames.includes('refreshTokens')) {
            await db.createCollection('refreshTokens');
            console.log('🔐 Created refreshTokens collection');
        }
        
    } catch (error) {
        console.error('❌ Database error:', error);
        process.exit(1);
    }
});

// ============ SOCKET.IO SETUP ============
const io = new Server(expressServer, { 
    cors: { 
        origin: "*", 
        methods: ["GET", "POST"] 
    } 
});

// Socket.IO authentication middleware
io.use((socket, next) => {
    try {
        const token = socket.handshake.auth.token;
        if (!token) return next(new Error('JWT token required'));
        const decoded = jwt.verify(token, JWT_ACCESS_TOKEN);
        socket.userId = decoded.userId;
        socket.username = decoded.username;
        next();
    } catch (err) {
        next(new Error('Invalid token'));
    }
});

// Socket.IO event handlers
io.on('connection', async (socket) => {
    socket.join(socket.userId);
    console.log(`👤 ${socket.username} (${socket.userId}) connected`);
    
    try {
        await updateUserOnlineStatus(socket.userId, socket.id, true);
        const [rooms, onlineUsers] = await Promise.all([
            getAllActiveRooms(),
            getOnlineUsers()
        ]);
        socket.emit('roomList', { rooms });
        io.emit('onlineUsers', { users: onlineUsers });
    } catch (err) {
        console.error("Initial data error:", err);
    }

    // ============ SOCKET EVENT HANDLERS ============

    socket.on('getRooms', async () => {
        try {
            const rooms = await getAllActiveRooms();
            socket.emit('roomList', { rooms });
        } catch (err) {
            socket.emit('error', { message: 'Failed to load rooms' });
        }
    });

    socket.on('getOnlineUsers', async () => {
        try {
            const users = await getOnlineUsers();
            socket.emit('onlineUsers', { users });
            socket.emit('onlineUsersForGroup', { users });
        } catch (err) {
            console.error('Online users error:', err);
        }
    });

    socket.on('createGroupRoom', async (data) => {
        const { roomName, participants, adminId } = data;
        
        try {
            const existingRoom = await getRoomByName(roomName);
            if (existingRoom) {
                socket.emit('error', { message: 'Group name already exists' });
                return;
            }
            const roomData = {
                name: roomName,
                isGroup: true,
                participants: [socket.userId, ...participants],
                admins: [adminId],
                createdBy: socket.userId,
                createdAt: new Date(),
                isActive: true,
                userCount: participants.length + 1
            };

            await createRoom(roomData);
            
            const rooms = await getAllActiveRooms();
            io.emit('roomList', { rooms });
            
            socket.emit('roomCreated', { room: roomData });
            console.log(`🆕 Group "${roomName}" created by ${socket.username}`);
        } catch (err) {
            console.error('Group creation error:', err);
            socket.emit('error', { message: 'Failed to create group' });
        }
    });

    socket.on('addUsersToGroup', async (data) => {
        const { room, users } = data;
        
        try {
            const roomDoc = await getRoomByName(room);
            if (!roomDoc || roomDoc.createdBy !== socket.userId) {
                socket.emit('error', { message: 'Only admin can add users' });
                return;
            }

            const database = await connectToDatabase();
            await database.collection('rooms').updateOne(
                { name: room },
                { 
                    $addToSet: { participants: { $each: users.map(u => u.id) } },
                    $inc: { userCount: users.length }
                }
            );

            socket.to(room).emit('userJoined', { 
                username: 'Admin', 
                message: `${users.map(u => u.username).join(', ')} added to group` 
            });
            socket.emit('success', { message: 'Users added successfully' });
            
            console.log(`${socket.username} added users to ${room}`);
        } catch (err) {
            console.error('Add users error:', err);
            socket.emit('error', { message: 'Failed to add users' });
        }
    });

    socket.on('createPrivateRoom', async (data) => {
        const { targetUserId, roomName } = data;
        
        try {
            const existingRoom = await getRoomByName(roomName);
            if (existingRoom) {
                socket.emit('error', { message: 'Private chat already exists' });
                return;
            }
            
            const roomData = {
                name: roomName,
                isGroup: false,
                participants: [socket.userId, targetUserId],
                createdBy: socket.userId,
                createdAt: new Date(),
                isActive: true,
                isPrivate: true
            };
            
            await createRoom(roomData);
            
            const rooms = await getAllActiveRooms();
            io.emit('roomList', { rooms });
            
            const targetUser = await getUserById(targetUserId);
            
            socket.emit('privateRoomCreated', { 
                room: roomData,
                targetUsername: targetUser?.username || 'User'
            });
            
            if (targetUser?.socketId) {
                io.to(targetUser.socketId).emit('newPrivateChat', {
                    fromUser: socket.username,
                    fromUserId: socket.userId,
                    roomName: roomName
                });
            }
            
        } catch (err) {
            console.error('Private room creation error:', err);
            socket.emit('error', { message: 'Failed to create private chat' });
        }
    });

    socket.on('joinRoom', async (data) => {
        const { room } = data;
        if (!room) return;
        
        try {
            // Leave previous room if any
            if (socket.currentRoom) {
                socket.leave(socket.currentRoom);
                socket.to(socket.currentRoom).emit('userLeft', { 
                    username: socket.username 
                });
            }
            
            // Join new room
            socket.join(room);
            socket.currentRoom = room;
            
            // Update or create room
            let roomDoc = await getRoomByName(room);
            if (!roomDoc) {
                roomDoc = await createRoom({ 
                    name: room, 
                    isGroup: true,
                    createdBy: socket.userId, 
                    createdAt: new Date(), 
                    isActive: true,
                    participants: [socket.userId]
                });
                
                const rooms = await getAllActiveRooms();
                io.emit('roomList', { rooms });
            } else {
                await updateRoomParticipants(room, socket.userId);
            }
            
            await updateUserOnlineStatus(socket.userId, socket.id, true, room);
            
            socket.to(room).emit('userJoined', { 
                username: socket.username,
                room: room
            });
            
            console.log(`📍 ${socket.username} joined ${room}`);
            
        } catch (err) {
            console.error('Join room error:', err);
            socket.emit('error', { message: 'Failed to join room' });
        }
    });

    socket.on('leaveRoom', async (data) => {
        const { room } = data;
        if (room && socket.currentRoom === room) {
            socket.leave(room);
            socket.to(room).emit('userLeft', { 
                username: socket.username,
                room: room
            });
            socket.currentRoom = null;
            console.log(`🚪 ${socket.username} left ${room}`);
        }
    });

    // Group Message Handler
    socket.on('message', async (data) => {
        const { room, text, senderId } = data;
        
        console.log('📨 SOCKET: Received group message:', {
            room, 
            text: text?.substring(0, 50),
            senderId: senderId || 'not provided',
            socketUserId: socket.userId
        });
        
        if (!room || !text?.trim()) {
            console.error('❌ Missing room or text');
            socket.emit('error', { message: 'Room and message required' });
            return;
        }

        const messageData = { 
            senderId: senderId || socket.userId,
            username: socket.username,
            room, 
            text: text.trim() 
        };

        try {
            const savedMsg = await saveMessage(messageData);
            console.log('✅ Message saved to DB. Broadcasting...');
            
            io.to(room).emit('message', {
                senderId: savedMsg.senderId.toString(),
                username: savedMsg.username,
                text: savedMsg.text,
                timestamp: savedMsg.timestamp,
                room: savedMsg.room,
                messageId: savedMsg._id.toString()
            });
            
            console.log(`📨 ${socket.username} → ${room}: ${text.substring(0, 50)}...`);
        } catch (err) {
            console.error('💥 Message save error:', err);
            socket.emit('error', { 
                message: 'Failed to save message to database',
                details: err.message 
            });
        }
    });

    // Private Message Handler
    socket.on('privateMessage', async ({ toUserId, text, room, senderId }) => {
        console.log('📩 SOCKET: Received private message:', {
            toUserId, 
            text: text?.substring(0, 50),
            room: room || 'not provided',
            senderId: senderId || 'not provided'
        });
        
        const privateRoomId = room || [socket.userId, toUserId].sort().join('_');
        
        try {
            let roomDoc = await getRoomByName(privateRoomId);
            if (!roomDoc) {
                console.log('🏠 Creating new private room:', privateRoomId);
                roomDoc = await createRoom({ 
                    name: privateRoomId, 
                    isGroup: false, 
                    participants: [socket.userId, toUserId],
                    createdBy: socket.userId, 
                    createdAt: new Date(), 
                    isActive: true,
                    isPrivate: true
                });
                
                const rooms = await getAllActiveRooms();
                io.emit('roomList', { rooms });
            }

            const messageData = {
                senderId: senderId || socket.userId,
                username: socket.username,
                room: privateRoomId,
                text: text.trim(),
                timestamp: new Date(),
                isPrivate: true
            };
            
            console.log('💾 Saving private message:', messageData);
            const savedMsg = await saveMessage(messageData);
            
            console.log('✅ Private message saved. Broadcasting to room:', privateRoomId);
            
            io.to(privateRoomId).emit('privateMessage', {
                senderId: savedMsg.senderId.toString(),
                username: savedMsg.username,
                text: savedMsg.text,
                timestamp: savedMsg.timestamp,
                room: privateRoomId,
                messageId: savedMsg._id.toString()
            });
            
            console.log(`📩 Private: ${socket.username} → ${toUserId}: ${text.substring(0, 30)}...`);
        } catch (err) {
            console.error("❌ Private message error:", err);
            socket.emit('error', { 
                message: 'Failed to save private message',
                details: err.message 
            });
        }
    });

    socket.on('typing', (data) => {
        const { room } = data;
        socket.to(room).emit('typing', { 
            username: socket.username, 
            room,
            userId: socket.userId 
        });
    });

    socket.on('stopTyping', (data) => {
        const { room } = data;
        socket.to(room).emit('stopTyping', { 
            username: socket.username, 
            room,
            userId: socket.userId 
        });
    });

    socket.on('messageDelivered', async (data) => {
        const { messageId, room } = data;
        try {
            const database = await connectToDatabase();
            await database.collection('messages').updateOne(
                { _id: new ObjectId(messageId) },
                { $set: { delivered: true, deliveredAt: new Date() } }
            );
            
            if (data.senderId !== socket.userId) {
                io.to(data.senderId).emit('messageDeliveryUpdate', {
                    messageId,
                    status: 'delivered',
                    deliveredAt: new Date()
                });
            }
        } catch (error) {
            console.error('Message delivery update error:', error);
        }
    });

    socket.on('messageRead', async (data) => {
        const { messageIds, room } = data;
        try {
            const database = await connectToDatabase();
            const objectIds = messageIds.map(id => new ObjectId(id));
            
            await database.collection('messages').updateMany(
                { _id: { $in: objectIds } },
                { $set: { read: true, readAt: new Date() } }
            );
            
            const messages = await database.collection('messages')
                .find({ _id: { $in: objectIds } })
                .toArray();
                
            messages.forEach(msg => {
                if (msg.senderId && msg.senderId.toString() !== socket.userId) {
                    io.to(msg.senderId.toString()).emit('messageReadUpdate', {
                        messageId: msg._id.toString(),
                        readBy: socket.userId,
                        readAt: new Date()
                    });
                }
            });
        } catch (error) {
            console.error('Message read update error:', error);
        }
    });

    socket.on('userActivity', async (data) => {
        const { isActive, lastActive } = data;
        try {
            await updateUserOnlineStatus(socket.userId, socket.id, isActive, socket.currentRoom);
            
            const onlineUsers = await getOnlineUsers();
            io.emit('presenceUpdate', {
                userId: socket.userId,
                username: socket.username,
                isActive,
                lastActive: lastActive || new Date(),
                onlineUsers: onlineUsers.length
            });
        } catch (error) {
            console.error('User activity update error:', error);
        }
    });

    socket.on('fileUpload', async (data) => {
        const { room, fileName, fileType, fileSize, base64Data } = data;
        
        try {
            const messageData = {
                senderId: socket.userId,
                username: socket.username,
                room,
                text: `[FILE] ${fileName}`,
                fileInfo: {
                    fileName,
                    fileType,
                    fileSize,
                    uploadedAt: new Date()
                },
                isFile: true,
                timestamp: new Date()
            };
            
            const savedMsg = await saveMessage(messageData);
            
            io.to(room).emit('fileMessage', {
                ...savedMsg,
                fileData: base64Data
            });
            
            console.log(`📁 ${socket.username} uploaded file to ${room}: ${fileName}`);
        } catch (error) {
            console.error('File upload error:', error);
            socket.emit('uploadError', { message: 'Failed to upload file' });
        }
    });

    socket.on('updateRoom', async (data) => {
        const { room, updates } = data;
        
        try {
            const roomDoc = await getRoomByName(room);
            if (!roomDoc) {
                socket.emit('error', { message: 'Room not found' });
                return;
            }
            
            if (!roomDoc.admins?.includes(socket.userId)) {
                socket.emit('error', { message: 'Only admins can update room' });
                return;
            }
            
            const database = await connectToDatabase();
            await database.collection('rooms').updateOne(
                { name: room },
                { $set: updates }
            );
            
            io.to(room).emit('roomUpdated', {
                room,
                updates,
                updatedBy: socket.username
            });
            
        } catch (error) {
            console.error('Room update error:', error);
            socket.emit('error', { message: 'Failed to update room' });
        }
    });

    socket.on('searchMessages', async (data) => {
        const { room, query } = data;
        
        try {
            const database = await connectToDatabase();
            const messages = await database.collection('messages')
                .find({ 
                    room,
                    text: { $regex: query, $options: 'i' }
                })
                .limit(50)
                .toArray();
                
            socket.emit('searchResults', {
                room,
                query,
                results: messages,
                count: messages.length
            });
        } catch (error) {
            console.error('Message search error:', error);
        }
    });

    socket.on('disconnect', async (reason) => {
        console.log(`👤 ${socket.username} (${socket.userId}) disconnected: ${reason}`);
        
        try {
            await updateUserOnlineStatus(socket.userId, null, false, null);
            
            if (socket.currentRoom) {
                socket.to(socket.currentRoom).emit('userLeft', { 
                    username: socket.username,
                    userId: socket.userId
                });
            }
            
            const onlineUsers = await getOnlineUsers();
            io.emit('onlineUsers', { users: onlineUsers });
            
        } catch (err) {
            console.error("Disconnect error:", err);
        }
    });
});