require('dotenv').config({path:'.env.local'});require('dotenv').config();const {Pool}=require('@neondatabase/serverless'),fs=require('fs');
const db=new Pool({connectionString:process.env.DATABASE_URL_UNPOOLED||process.env.DATABASE_URL});
db.query(fs.readFileSync(__dirname+'/schema.sql','utf8')).then(()=>{console.log('Database ready');process.exit()}).catch(e=>{console.error(e);process.exit(1)});
