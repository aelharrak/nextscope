FROM node:18
WORKDIR /app
COPY . .
RUN npm install
ENV DATABASE_URL=postgres://admin:fake-password@localhost:5432/app
RUN npm run build
EXPOSE 3000
CMD ["npm", "start"]
