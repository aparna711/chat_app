import dotenv from 'dotenv';
dotenv.config();
import { ObjectId } from 'mongodb';
import express from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { Server } from 'socket.io';
import cors from 'cors';
import crypto from 'crypto';
import { 
    storeRefreshToken, getRefreshToken, deleteRefreshToken
    connectToDatabase, saveMessage, getMessages, getUsersInRoom, 
    getAllActiveRooms, createRoom, createUser, getUserByEmail, getUserById, login,
    updateUserOnlineStatus, removeUserBySocketId, getRoomByName, getRoomByRoomId, getOnlineUsers
} from './mongoDemo.js';

const app = express();
const PORT = process.env.PORT || 9698;
const JWT_ACCESS_TOKEN= process.env.JWT_ACCESS_TOKEN || 'your-super-secret-jwt-key-change-this';

app.use(cors({ origin: "*", methods: ["GET", "POST", "PUT", "DELETE", "OPTIONS"], allowedHeaders: ["Content-Type", "Authorization"] }));
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

const authenticateToken = (req, res, next) => {
    const authHeader = req.headers['authorization'];
    const token = authHeader && authHeader.split(' ')[1];
    if (!token) {
        return res.status(401).json({ success: false, message: 'Access token required' });
    }
    jwt.verify(token, JWT_ACCESS_TOKEN (err, user) => {
        if (err) {
            console.log("JWT verification failed:", err.message);
            return res.status(403).json({ success: false, message: 'Invalid token' });
        }
        req.user = user;
        next();
    });
};

// API Routes (unchanged)
app.get('/re', (req, res) => { res.send("hi"); });

app.post('/api/register', async (req, res) => {
    try {
        const { username, email, password } = req.body;
        const existing = await getUserByEmail(email);
        if (existing) return res.status(400).json({ success: false, message: "Email already registered" });
        const hashedPassword = await bcrypt.hash(password, 10);
        const result = await createUser({ username, email, password: hashedPassword, createdAt: new Date(), isOnline: false });
        res.status(201).json({ success: true, userId: result.insertedId.toString() });
    } catch (error) {
        console.error('Register error:', error);
        res.status(500).json({ success: false, message: error.message });
    }
});


// Update /api/login endpoint
app.post('/api/login', async (req, res) => {
    try {
        const { email, password } = req.body;
        const user = await login(email, password);
        if (user) {
            const accessToken = jwt.sign(
                { userId: user._id.toString(), username: user.username, email: user.email }, 
                JWT_ACCESS_TOKEN, 
                { expiresIn: '15m' }  // Short-lived access token
            );
            
            const refreshToken = crypto.randomBytes(64).toString('hex');
            const refreshTokenExpiry = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000); // 7 days
            
            // Store refresh token in MongoDB (add this function to mongoDemo.js)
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
    } 
    catch (error) {
        console.error('Login error:', error);
        res.status(500).json({ success: false, message: error.message });
    }
});

// New endpoint: Refresh access token
app.post('/api/refresh-token', async (req, res) => {
    try {
        const { refreshToken } = req.body;
        if (!refreshToken) {
            return res.status(401).json({ success: false, message: 'Refresh token required' });
        }
        
        // Verify refresh token exists and not expired (implement in mongoDemo.js)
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
            refreshToken: refreshToken  // Return same refresh token
        });
    } catch (error) {
        console.error('Refresh token error:', error);
        res.status(500).json({ success: false, message: 'Server error' });
    }
});

// New endpoint: Logout - delete refresh token
app.post('/api/logout', async (req, res) => {
    try {
        const { refreshToken } = req.body;
        if (refreshToken) {
            // Delete refresh token from MongoDB (implement in mongoDemo.js)
            await deleteRefreshToken(refreshToken);
        }
        res.json({ success: true, message: 'Logged out successfully' });
    } catch (error) {
        console.error('Logout error:', error);
        res.status(500).json({ success: false, message: 'Server error' });
    }
});


app.get('/api/users/:id', authenticateToken, async (req, res) => {
    try {
        const userId = req.params.id;
        if (userId !== req.user.userId) return res.status(403).json({ success: false, message: "Unauthorized" });
        if (!ObjectId.isValid(userId)) return res.status(400).json({ success: false, message: "Invalid ID format" });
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

app.post('/api/validate-token', authenticateToken, (req, res) => {
    res.json({ success: true, user: req.user });
});


// GET Chat History for a specific room
app.get('/api/messages/:room', authenticateToken, async (req, res) => {
    try {
        const { room } = req.params;
        // This assumes you have a getMessages function in your mongo.js
        const messages = await getMessages(room); 
        console.log("hi");
        res.status(200).json(messages);
    } catch (error) {
         console.log("hi prev chat");
        console.error('Error fetching messages:', error);
        res.status(500).json({ success: false, message: "Could not load messages" });
    }
});

// GET Online Users
app.get('/api/online-users', authenticateToken, async (req, res) => {
    try {
        // This assumes you have a getUsersInRoom or similar online query in mongo.js
        const users = await getUsersInRoom(); 
        res.status(200).json(users);
    } catch (error) {
        console.error('Error fetching online users:', error);
        res.status(500).json({ success: false, message: "Could not load online users" });
    }
});

app.get('/api/rooms/:roomId', async (req, res) => {
    try {
        const { roomId } = req.params;

        // 1. Convert the string roomId into a MongoDB ObjectId
        const room =  await getRoomByRoomId(roomId);
        console.log("Room : ", room);
        if (!room) {
            return res.status(404).json({ message: "Room not found" });
        }

        // 2. Return the plain object to the frontend
        res.json({
            id: room._id,
            isGroup: room.isGroup || false,
            participants: room.participants || [], 
            name: room.name || "Chat"
        });

    } catch (error) {
        console.error(error);
        res.status(500).json({ error: "Invalid ID format or Server Error" });
    }
});
const expressServer = app.listen(PORT, '0.0.0.0', async () => {
    console.log(`Server running on port ${PORT}`);
    try {
        await connectToDatabase();
        console.log('Database connected');
    } catch (error) {
        console.error('Database error:', error);
    }
});
const io = new Server(expressServer, { cors: { origin: "*", methods: ["GET", "POST"] } });

io.use((socket, next) => {
    try {
        const token = socket.handshake.auth.token;
        if (!token) return next(new Error('JWT token required'));
        const decoded = jwt.verify(token, JWT_SECRET);
        socket.userId = decoded.userId;
        console.log("hi",socket.userId)
        socket.username = decoded.username;
        next();
    } catch (err) {
        next(new Error('Invalid token'));
    }
});

io.on('connection', async (socket) => {
    socket.join(socket.userId); 
    console.log(`User ${socket.username} joined their private ID room: ${socket.userId}`);
    // console.log(`👤 ${socket.username} connected (${socket.id})`);
    
    try {
        await updateUserOnlineStatus(socket.userId, socket.id, true);  // FIXED: pass _id
    } catch (err) {
        console.error("Online status error:", err);
    }


    try {
        const [rooms, onlineUsers] = await Promise.all([
            getAllActiveRooms(),
            getOnlineUsers()
        ]);
        socket.emit('roomList', { rooms });
        io.emit('onlineUsers', { users: onlineUsers });
    } catch (err) {
        console.error("Initial data fetch error:", err);
    }
    // Get Rooms (FIXED: await + import)
    socket.on('getRooms', async () => {
        try {
            const rooms = await getAllActiveRooms();
            socket.emit('roomList', { rooms });
        } catch (err) {
            socket.emit('error', { message: 'Failed to load rooms' });
        }
    });


    // Create Room (SINGLE)
    socket.on('createRoom', async (data) => {
        const { roomName } = data;
        if (!roomName || roomName.trim().length < 2) {
            socket.emit('error', { message: 'Room name must be at least 2 characters' });
            return;
        }
        try {
            const existingRoom = await getRoomByName(roomName.trim());
            if (existingRoom) {
                socket.emit('error', { message: 'Room already exists' });
                return;
            }
            await createRoom({ name: roomName.trim(), createdBy: socket.userId, createdAt: new Date(), userCount: 1, isActive: true });
            socket.join(roomName.trim());
            const rooms = await getAllActiveRooms();
            io.emit('roomList', { rooms });
            socket.emit('roomCreated', { room: { name: roomName.trim() } });
            console.log(`🆕 Room created: ${roomName.trim()} by ${socket.username}`);
        } catch (err) {
            console.error('Create room error:', err);
            socket.emit('error', { message: 'Failed to create room' });
        }
    });

    // Join Room (SINGLE - FIXED persistence)
    socket.on('joinRoom', async (data) => {
        const { room } = data;
        socket.join(room);
        
        let roomDoc = await getRoomByName(room);
        console("Room Name 1:", roomDoc)
        if (!roomDoc) {
            roomDoc = await createRoom({ name: room, createdBy: socket.userId, createdAt: new Date(), isActive: true });
            console.log("Room Name 2:", roomDoc)
        }
        
        socket.to(room).emit('userJoined', { username: socket.username });
        socket.broadcast.emit('userJoined', { username: socket.username });
        await updateUserOnlineStatus(socket.userId, socket.id, true, room);
    });
    socket.on('message', async (data) => {
            const { room, text } = data;
            
            const messageData = { 
                userId: socket.userId, 
                username: socket.username, 
                room, 
                text, 
                timestamp: new Date() 
            };

            try {
                const savedMsg = await saveMessage(messageData);

                if (savedMsg.isPrivate) {
                    // Send to both users in the private room
                    io.to(room).emit('privateMessage', savedMsg);
                    // Optionally emit a notification for UI "toast" alerts
                    io.to(savedMsg.recipientId.toString()).emit('new_dm', savedMsg);
                } else {
                    // Standard group broadcast
                    socket.to(room).emit('message', savedMsg);
                }
            } catch (err) {
                socket.emit('error', { message: "Message failed to send" });
            }
        });

socket.on('privateMessage', async ({ toUserId, text }) => {
    // 1. Generate a consistent room ID regardless of who starts the chat
    const privateRoomId = [socket.userId, toUserId].sort().join('_');
    
    try {
        // 2. Ensure the room exists in the DB so it's "Active"
        let roomDoc = await getRoomByName(privateRoomId);
        if (!roomDoc) {
            await createRoom({ 
                name: privateRoomId, 
                isGroup: false, 
                participants: [socket.userId, toUserId],
                createdBy: socket.userId, 
                createdAt: new Date(), 
                isActive: true 
            });
            // Notify everyone of the new active room
            const rooms = await getAllActiveRooms();
            io.emit('roomList', { rooms });
        }

        // 3. Save and Emit the message
        const messageData = {
            userId: socket.userId, // saveMessage expects userId
            username: socket.username,
            room: privateRoomId,
            text,
            timestamp: new Date()
        };
        
        const savedMsg = await saveMessage(messageData);
        
        socket.join(privateRoomId);
        io.to(privateRoomId).emit('privateMessage', savedMsg);
    } catch (err) {
        console.error("Private message error:", err);
    }
});

    // Typing
    socket.on('typing', (data) => {
        socket.to(data.room).emit('typing', { username: socket.username });
    });

    // Disconnect
    socket.on('disconnect', async () => {
        console.log(`👤 ${socket.username} disconnected (${socket.id})`);
        try {
            await removeUserBySocketId(socket.id);
            socket.broadcast.emit('userLeft', { username: socket.username });
        } catch (err) {
            console.error("Disconnect error:", err);
        }
    });

    // Send online users
    try {
        const onlineUsers = await getOnlineUsers();  // Add this function to mongo.js below
        io.emit('onlineUsers', { users: onlineUsers });
    } catch (err) {
        console.error('Online users error:', err);
    }
});











