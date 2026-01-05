import dotenv from 'dotenv';
dotenv.config();
import { ObjectId } from 'mongodb';
import express from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken'; // ADD THIS
import { Server } from 'socket.io';
import cors from 'cors';
import { 
    connectToDatabase, saveMessage, getMessages, getUsersInRoom, 
    getAllActiveRooms, createRoom, createUser, getUserByEmail,getUserById, login,
    updateUserOnlineStatus, removeUserBySocketId 
} from './mongo.js';

const app = express();
const PORT = process.env.PORT || 9698;
const JWT_SECRET = process.env.JWT_SECRET || 'your-super-secret-jwt-key-change-this'; // ADD TO .env

// 1. MIDDLEWARE ✅ Updated with JWT
app.use(cors({ 
    origin: "*",  
    methods: ["GET", "POST", "PUT", "DELETE", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Authorization"]
}));
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// JWT Middleware - PROTECT ROUTES
// const authenticateToken = (req, res, next) => {
//     const authHeader = req.headers['authorization'];
//     console.log(authHeader);
//     const token = authHeader && authHeader.split(' ')[1]; // Bearer TOKEN

//     if (!token) {
//         return res.status(401).json({ success: false, message: 'Access token required' });
//     }

//     jwt.verify(token, JWT_SECRET, (err, user) => {
//         if (err) {
//             console.log("Rough JWT authentication sucessful");
//             return res.status(403).json({ success: false, message: 'Invalid token' });
//         }
//         req.user = user;
//         next();
//     });
// };
const authenticateToken = (req, res, next) => {
    const authHeader = req.headers['authorization'];
    console.log('Auth header:', authHeader);
    const token = authHeader && authHeader.split(' ')[1];

    if (!token) {
        return res.status(401).json({ success: false, message: 'Access token required' });
    }

    jwt.verify(token, JWT_SECRET, (err, user) => {
        if (err) {
            console.log("JWT verification failed:", err.message); // Fix log message
            return res.status(403).json({ success: false, message: 'Invalid token' });
        }
        req.user = user;
        next();
    });
};

// 2. API ROUTES ✅ Protected with JWT
app.get('/re', (req, res) => {
    console.log("hi");
    res.send("hi");
});

app.post('/api/register', async (req, res) => {
    try {
        const { username, email, password } = req.body;
        console.log('REGISTER:', username, email);

        const existing = await getUserByEmail(email);
        if (existing) {
            return res.status(400).json({ success: false, message: "Email already registered" });
        }

        const hashedPassword = await bcrypt.hash(password, 10);
        const result = await createUser({
            username, email, password: hashedPassword,
            createdAt: new Date(), isOnline: false
        });

        console.log('User created:', result);
        res.status(201).json({ success: true, userId: result.insertedId.toString()});
    } catch (error) {
        console.error('Register error:', error);
        res.status(500).json({ success: false, message: error.message });
    }
});

app.post('/api/login', async (req, res) => {
    try {
        const { email, password } = req.body;
        console.log('LOGIN:', email);
        const user = await login(email, password);
        
        if (user) {
            // GENERATE JWT TOKEN
            const token = jwt.sign(
                { 
                    userId: user._id.toString(), 
                    username: user.username, 
                    email: user.email 
                }, 
                JWT_SECRET, 
                { expiresIn: '24h' }
            );
            
            console.log('Login success:',  user.username);
            res.status(200).json({ 
                success: true, 
                user: {
                    ...user,
                    token // ADD TOKEN TO RESPONSE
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

// PROTECTED ROUTES - Require JWT
app.get('/api/users/:id', authenticateToken, async (req, res) => { // ADD authenticateToken
    try {
        const userId = req.params.id;
        console.log('Fetching user with ID:', userId, 'by user:', req.user.userId);

        // CHECK PERMISSION - Only allow user to fetch own data
        if (userId !== req.user.userId) {
            return res.status(403).json({ success: false, message: "Unauthorized" });
        }

        if (!ObjectId.isValid(userId)) {
            return res.status(400).json({ success: false, message: "Invalid ID format" });
        }

        const user = await getUserById(userId);
        if (user) {
            delete user.password; 
            res.status(200).json(user);
        } else {
            res.status(404).json({ success: false, message: "User not found" });
        }
    } catch (error) {
        console.error('Error fetching user:', error);
        res.status(500).json({ success: false, message: "Internal Server Error" });
    }
});


// NEW: Token validation endpoint
app.post('/api/validate-token', authenticateToken, (req, res) => {
    res.json({ success: true, user: req.user });
});

// 3. SERVER START
const expressServer = app.listen(PORT, '0.0.0.0', async () => {
    console.log(`Server running on port ${PORT}`);
    try {
        await connectToDatabase();
        console.log('Database connected');
    } catch (error) {
        console.error('Database error:', error);
    }
});

// 4. SOCKET.IO ✅ Updated with JWT
const io = new Server(expressServer, {
    cors: { origin: "*", methods: ["GET", "POST"] }
});





// Socket JWT Middleware
io.use((socket, next) => {
    try {
        const token = socket.handshake.auth.token;
        if (!token) {
            return next(new Error('JWT token required'));
        }

        const decoded = jwt.verify(token, JWT_SECRET);
        socket.userId = decoded.userId;
        socket.username = decoded.username;
        next();
    } catch (err) {
        next(new Error('Invalid token'));
    }
});
io.on('connection', async (socket) => {
    console.log(`👤 ${socket.username} connected (${socket.id})`);
    
    try {
        await updateUserOnlineStatus(socket.userId, socket.id, true);
    } catch (err) {
        console.error("Online status error:", err);
    }

    // ✅ ADD THESE MISSING EVENTS
    socket.on('getRooms', (data) => {
        const rooms = getAllActiveRooms(); // Your Mongo function
        socket.emit('roomList', { rooms });
    });

    // ✅ ADD THIS CREATE ROOM EVENT (inside io.on('connection'))
    socket.on('createRoom', async (data) => {
        const { roomName } = data;
        
        if (!roomName || roomName.trim().length < 2) {
            socket.emit('error', { message: 'Room name must be at least 2 characters' });
            return;
        }

        try {
            // Check if room already exists
            const existingRoom = await getRoomByName(roomName.trim());
            if (existingRoom) {
                socket.emit('error', { message: 'Room already exists' });
                return;
            }

            // Create new room
            const newRoom = await createRoom({
                name: roomName.trim(),
                createdBy: socket.userId,
                createdAt: new Date(),
                userCount: 1,
                isActive: true
            });

            // Auto-join creator to the room
            socket.join(newRoom.name);
            socket.emit('userJoined', { username: socket.username });
            
            // Update room list for all users
            const rooms = await getAllActiveRooms();
            io.emit('roomList', { rooms });
            
            socket.emit('roomCreated', { room: newRoom });
            console.log(`🆕 Room created: ${newRoom.name} by ${socket.username}`);
            
        } catch (err) {
            console.error('Create room error:', err);
            socket.emit('error', { message: 'Failed to create room' });
        }
    });


    socket.on('joinRoom', async (data) => {
        const { room } = data;
        socket.join(room);
        //check if room exist already
        //if not then create a room and add to the database

        
        socket.to(room).emit('userJoined', { username: socket.username });
        socket.emit('userJoined', { username: socket.username });
        
        // Update room list for all users
        const rooms = await getAllActiveRooms();
        io.emit('roomList', { rooms });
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
        
        await saveMessage(messageData);
        socket.to(room).emit('message', messageData);
    });

    socket.on('typing', (data) => {
        socket.to(data.room).emit('typing', { username: socket.username });
    });

    socket.on('disconnect', async () => {
        console.log(`👤 ${socket.username} disconnected (${socket.id})`);
        try {
            await removeUserBySocketId(socket.id);
            socket.broadcast.emit('userLeft', { username: socket.username });
        } catch (err) {
            console.error("Disconnect error:", err);
        }
    });

    // Send online users list
    const onlineUsers = await getUsersInRoom(); // or your online users query
    console.log(onlineUsers);
    io.emit('onlineUsers', { users: onlineUsers });
});


// io.on('connection', async (socket) => {
//     console.log(`👤 ${socket.username} connected (${socket.id})`);
//     // socket.broadcast.emit("first_connection", `User is connected with Socket ID :${socket.id} is connected.`)
    
//     // socket.on('message',()=>{
//     //     io.emit('Hi server has sent this message');
//     // })
//     try {
//         await updateUserOnlineStatus(socket.userId, socket.id, true);
//     } catch (err) {
//         console.error("Online status error:", err);
//     }
// });

// export { io }; // Export if needed elsewhere
