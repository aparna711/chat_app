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
    storeRefreshToken, getRefreshToken, deleteRefreshToken,
    connectToDatabase, saveMessage, getMessages, getUsersInRoom, 
    getAllActiveRooms, createRoom, createUser, getUserByEmail, 
    getUserById, login,updateRoomParticipants,
    updateUserOnlineStatus, removeUserBySocketId, 
    getRoomByName, getRoomByRoomId, getOnlineUsers
} from './backend_mongo.js';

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
    jwt.verify(token, JWT_ACCESS_TOKEN ,(err, user) => {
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



app.get('/api/messages/:room', authenticateToken, async (req, res) => {
    try {
        const { room } = req.params;
        const userId = req.user.userId;
        
        console.log(`🔍 DEBUG: Fetching messages for room: "${room}"`);
        console.log(`🔍 DEBUG: Requesting user ID: ${userId}`);
        console.log(`🔍 DEBUG: Decoded user from token:`, req.user);
        
        // Check if user has access to this room
        if (room.includes('_')) {
            const roomParts = room.split('_');
            console.log(`🔍 DEBUG: Private room parts:`, roomParts);
            
            if (!roomParts.includes(userId)) {
                console.log(`🚫 ACCESS DENIED: User ${userId} not in room ${room}`);
                return res.status(403).json({ 
                    success: false, 
                    message: "Access denied to private chat" 
                });
            }
        }
        
        // Fetch messages from database
        console.log(`🔍 DEBUG: Calling getMessages("${room}")`);
        const messages = await getMessages(room);
        
        console.log(`🔍 DEBUG: Found ${messages.length} raw messages`);
        console.log(`🔍 DEBUG: Sample message:`, messages[0]);
        
        // Format messages for frontend
        const formattedMessages = messages.map(msg => {
            console.log(`🔍 DEBUG: Processing message:`, {
                _id: msg._id,
                senderId: msg.senderId,
                room: msg.room,
                text: msg.text?.substring(0, 50)
            });
            
            return {
                id: msg._id?.toString(),
                senderId: msg.senderId?.toString(),
                username: msg.username,
                text: msg.text,
                timestamp: msg.timestamp,
                room: msg.room,
                isPrivate: msg.isPrivate || false
            };
        });
        
        console.log(`✅ DEBUG: Returning ${formattedMessages.length} formatted messages`);
        
        res.status(200).json(formattedMessages);
    } catch (error) {
        console.error('❌ ERROR in /api/messages/:', error);
        res.status(500).json({ 
            success: false, 
            message: "Could not load messages",
            error: error.message 
        });
    }
});






// GET Online Users
app.get('/api/online-users', authenticateToken, async (req, res) => {
    try {
        // This assumes you have a getUsersInRoom or similar online query in mongo.js
        const users = await getOnlineUsers(); 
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


// Add this endpoint after your other API routes
app.get('/api/rooms/exists/:roomName', authenticateToken, async (req, res) => {
    try {
        const { roomName } = req.params;
        const room = await getRoomByName(roomName);
        
        if (room) {
            res.json({ exists: true, room });
        } else {
            res.status(404).json({ exists: false });
        }
    } catch (error) {
        console.error('Room check error:', error);
        res.status(500).json({ success: false, message: 'Server error' });
    }
});

// Add this for group creation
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
        const decoded = jwt.verify(token, JWT_ACCESS_TOKEN);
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

    socket.on('getRooms', async () => {
        try {
            const rooms = await getAllActiveRooms();
            socket.emit('roomList', { rooms });
        } catch (err) {
            socket.emit('error', { message: 'Failed to load rooms' });
        }
    });





    // Add these new handlers inside io.on('connection', async (socket) => { ... })

socket.on('getOnlineUsers', async () => {
    try {
        const users = await getOnlineUsers();
        socket.emit('onlineUsers', { users });
        socket.emit('onlineUsersForGroup', { users }); // For group creation
    } catch (err) {
        console.error('Online users error:', err);
    }
});

socket.on('createGroupRoom', async (data) => {
    const { roomName, participants, adminId } = data;
    
    try {
        // Check if room exists
        const existingRoom = await getRoomByName(roomName);
        if (existingRoom) {
            socket.emit('error', { message: 'Group name already exists' });
            return;
        }

        // Create group room with admin and participants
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
        
        // Notify all users and refresh room lists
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

        // Add users to room participants (you might want to notify them too)
        await db.collection('rooms').updateOne(
            { name: room },
            { 
                $addToSet: { participants: { $each: users.map(u => u.id) } },
                $inc: { userCount: users.length }
            }
        );

        socket.to(room).emit('userJoined', { username: 'Admin', message: `${users.map(u => u.username).join(', ')} added to group` });
        socket.emit('success', { message: 'Users added successfully' });
        
        console.log(`${socket.username} added users to ${room}`);
    } catch (err) {
        console.error('Add users error:', err);
        socket.emit('error', { message: 'Failed to add users' });
    }
});

    // ✅ FIXED GROUP MESSAGE HANDLER
    // socket.on('message', async (data) => {
    //     const { room, text } = data;
        
    //     if (!room || !text?.trim()) {
    //         socket.emit('error', { message: 'Room and message required' });
    //         return;
    //     }

    //     const messageData = { 
    //         senderId: socket.userId,
    //         username: socket.username,
    //         room, 
    //         text: text.trim() 
    //     };

    //     try {
    //         const savedMsg = await saveMessage(messageData);
    //         socket.to(room).emit('message', {
    //             senderId: savedMsg.senderId.toString(),
    //             username: savedMsg.username,
    //             text: savedMsg.text,
    //             time: savedMsg.timestamp,
    //             room: savedMsg.room
    //         });
    //         console.log(`📨 ${socket.username} → ${room}`);
    //     } catch (err) {
    //         console.error('💥 Message error:', err);
    //         socket.emit('error', { message: 'Failed to send message' });
    //     }
    // });
    // Update the 'message' handler (group messages):
// socket.on('message', async (data) => {
//     const { room, text, senderId } = data;
    
//     if (!room || !text?.trim()) {
//         socket.emit('error', { message: 'Room and message required' });
//         return;
//     }

//     const messageData = { 
//         senderId: senderId || socket.userId, // Use provided senderId or socket user
//         username: socket.username,
//         room, 
//         text: text.trim() 
//     };

//     try {
//         const savedMsg = await saveMessage(messageData);
        
//         // Emit to everyone in the room (including sender)
//         io.to(room).emit('message', {
//             senderId: savedMsg.senderId.toString(),
//             username: savedMsg.username,
//             text: savedMsg.text,
//             timestamp: savedMsg.timestamp,
//             room: savedMsg.room,
//             messageId: savedMsg._id.toString()
//         });
        
//         console.log(`📨 ${socket.username} → ${room}: ${text.substring(0, 50)}...`);
//     } catch (err) {
//         console.error('💥 Message save error:', err);
//         socket.emit('error', { message: 'Failed to save message to database' });
//     }
// });

// Update the 'privateMessage' handler:
// socket.on('privateMessage', async ({ toUserId, text, room, senderId }) => {
//     const privateRoomId = room || [socket.userId, toUserId].sort().join('_');
    
//     try {
//         let roomDoc = await getRoomByName(privateRoomId);
//         if (!roomDoc) {
//             roomDoc = await createRoom({ 
//                 name: privateRoomId, 
//                 isGroup: false, 
//                 participants: [socket.userId, toUserId],
//                 createdBy: socket.userId, 
//                 createdAt: new Date(), 
//                 isActive: true,
//                 isPrivate: true
//             });
            
//             const rooms = await getAllActiveRooms();
//             io.emit('roomList', { rooms });
//         }

//         // Save message
//         const messageData = {
//             senderId: senderId || socket.userId, // Use provided or socket user
//             username: socket.username,
//             room: privateRoomId,
//             text: text.trim(),
//             timestamp: new Date(),
//             isPrivate: true
//         };
        
//         const savedMsg = await saveMessage(messageData);
        
//         // Emit to both users
//         io.to(privateRoomId).emit('privateMessage', {
//             senderId: savedMsg.senderId.toString(),
//             username: savedMsg.username,
//             text: savedMsg.text,
//             timestamp: savedMsg.timestamp,
//             room: privateRoomId,
//             messageId: savedMsg._id.toString()
//         });
        
//         console.log(`📩 Private: ${socket.username} → ${toUserId}: ${text.substring(0, 30)}...`);
//     } catch (err) {
//         console.error("Private message error:", err);
//         socket.emit('error', { message: 'Failed to save private message' });
//     }
// });





// ✅ FIXED: Group message handler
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
        senderId: senderId || socket.userId, // Use provided or socket user
        username: socket.username,
        room, 
        text: text.trim() 
    };

    try {
        const savedMsg = await saveMessage(messageData);
        console.log('✅ Message saved to DB. Broadcasting...');
        
        // ✅ Emit to everyone in the room (including sender)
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

// ✅ FIXED: Private message handler
socket.on('privateMessage', async ({ toUserId, text, room, senderId }) => {
    console.log('📩 SOCKET: Received private message:', {
        toUserId, 
        text: text?.substring(0, 50),
        room: room || 'not provided',
        senderId: senderId || 'not provided'
    });
    
    const privateRoomId = room || [socket.userId, toUserId].sort().join('_');
    
    try {
        // ✅ Check/create room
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

        // ✅ Save message with proper senderId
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
        
        // ✅ Emit to both users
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
 


socket.on('createPrivateRoom', async (data) => {
    const { targetUserId, roomName } = data;
    
    try {
        // Check if room already exists
        const existingRoom = await getRoomByName(roomName);
        if (existingRoom) {
            socket.emit('error', { message: 'Private chat already exists' });
            return;
        }
        
        // Create private room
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
        
        // Notify both users
        const rooms = await getAllActiveRooms();
        io.emit('roomList', { rooms });
        
        // Get target user info for notification
        const targetUser = await getUserById(targetUserId);
        
        socket.emit('privateRoomCreated', { 
            room: roomData,
            targetUsername: targetUser?.username || 'User'
        });
        
        // Notify the other user if online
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

// Enhanced joinRoom handler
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
            // Auto-create public room if it doesn't exist
            roomDoc = await createRoom({ 
                name: room, 
                isGroup: true, // Default to group
                createdBy: socket.userId, 
                createdAt: new Date(), 
                isActive: true,
                participants: [socket.userId]
            });
            
            // Notify everyone
            const rooms = await getAllActiveRooms();
            io.emit('roomList', { rooms });
        } else {
            // Update participant list
            await updateRoomParticipants(room, socket.userId);
        }
        
        // Update user status
        await updateUserOnlineStatus(socket.userId, socket.id, true, room);
        
        // Notify others in the room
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
    socket.on('typing', (data) => {
        socket.to(data.room).emit('typing', { username: socket.username });
    });

    socket.on('disconnect', async () => {
        console.log(`👤 ${socket.username} disconnected`);
        try {
            await removeUserBySocketId(socket.id);
            socket.broadcast.emit('userLeft', { username: socket.username });
        } catch (err) {
            console.error("Disconnect error:", err);
        }
    });
});