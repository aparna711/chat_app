import dotenv from 'dotenv';
dotenv.config();
import { ObjectId } from 'mongodb';
import express from 'express';
import bcrypt from 'bcryptjs';
import { Server } from 'socket.io';
import cors from 'cors';
import { 
    connectToDatabase, saveMessage, getMessages, getUsersInRoom, 
    getAllActiveRooms, createRoom, createUser, getUserByEmail,getUserById, login,
    updateUserOnlineStatus, removeUserBySocketId 
} from './mongo.js';

const app = express();
const PORT = process.env.PORT || 9698;

// 1. MIDDLEWARE ✅ Perfect
// app.use(cors({ origin: "*" }));
// app.use(cors());

app.use(cors({ 
    origin: "*",  // Allow all origins for testing
    methods: ["GET", "POST", "PUT", "DELETE", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Authorization"]
}));
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// 2. API ROUTES ✅ Perfect order
app.get('/re', (req, res) => {
    console.log("hi");
    res.send("hi");
});
app.post('/api/register', async (req, res) => {
    try {
        const { username, email, password } = req.body;
        console.log('REGISTER:', username, email, password);
        
        const existing = await getUserByEmail(email);
        console.log('Existing user:', existing);
        
        if (existing) {
            return res.status(400).json({ success: false, message: "Email already registered" });
        }

        const hashedPassword = await bcrypt.hash(password, 10);
        const result = await createUser({
            username, email, password: hashedPassword,
            createdAt: new Date(), isOnline: false
        });
              // In your register route, return the userId:


        console.log('User created:', result);
        res.status(201).json({ success: true, userId: result.insertedId.toString()});
    } catch (error) {
        console.error('Register error:', error);
        res.status(500).json({ success: false, message: error.message });
    }
});

// ❌ REMOVE THIS GET ROUTE
// app.get('/api/register', ...);  // DELETE

app.post('/api/login', async (req, res) => {
    try {
        const { email, password } = req.body;
        console.log('LOGIN:', email);
        const user = await login(email, password);
        if (user) {
            console.log('Login success:', user.username);
            res.status(200).json({ success: true, user });
        } else {
            res.status(401).json({ success: false, message: "Invalid credentials" });
        }
    } catch (error) {
        console.error('Login error:', error);
        res.status(500).json({ success: false, message: error.message });
    }
});






app.get('/api/users/:id', async (req, res) => {
    try {
        const userId = req.params.id; // This captures the ID from the URL
        console.log('Fetching user with ID:', userId);

        // 1. Validate the ID format for MongoDB
        if (!ObjectId.isValid(userId)) {
            return res.status(400).json({ success: false, message: "Invalid ID format" });
        }

        // 2. Query MongoDB
        const user = await getUserById(userId);

        // 3. Send response back to PHP
        if (user) {
            // Remove password before sending for security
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
// 3. SERVER START ✅ Perfect
const expressServer = app.listen(PORT,'0.0.0.0', async () => {
    console.log(` Server running on port ${PORT}`);
    try {
        await connectToDatabase();
        console.log(' Database connected');
    } catch (error) {
        console.error(' Database error:', error);
    }
});

// 4. SOCKET.IO ✅ Perfect
const io = new Server(expressServer, {
    cors: { origin: "*", methods: ["GET", "POST"] }
});

io.use((socket, next) => {
    const { userId, username } = socket.handshake.auth;
    if (!userId || !username) {
        return next(new Error('Authentication required'));
    }
    socket.userId = userId;
    socket.username = username;
    next();
});

io.on('connection', async (socket) => {
    console.log(`👤 ${socket.username} connected (${socket.id})`);
    
    try {
        await updateUserOnlineStatus(socket.userId, socket.id, true);
    } catch (err) {
        console.error("Online status error:", err);
    }

    // Rest of your socket events... ✅ All good
});


