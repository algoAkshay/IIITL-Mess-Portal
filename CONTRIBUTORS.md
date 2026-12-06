# Contribution Ownership

This document records the agreed feature ownership for the IIITL Mess Portal project.

## Akshay Kumar

**Backend ownership for student coupon and payment services**

- Student coupon purchasing APIs and persistence
- Razorpay order creation and payment verification
- Purchase-history data and retrieval APIs
- Student QR credential generation and secret management
- Gemini-powered meal selection backend
- Automated coupon reminder service
- Weekly coupon rollover service

## Nayaab Zameer

**Complete frontend ownership and full-stack ownership of mess operations**

- Entire React frontend, including student, administration and scanner interfaces
- Weekly mess schedule and menu APIs
- Meal timing and pricing management
- Menu management
- Student dish-rating APIs and administration views
- Admin dashboard and meal-consumption analytics
- QR scanning interface and coupon-verification endpoint
- Application-level integration of the feature modules

## API boundaries

Student coupon, payment, purchase-history, QR credential and Gemini interfaces are consumed by the React application through backend APIs owned by Akshay Kumar. Mess schedule, menu, rating, administration, meal analytics and coupon-verification behavior are owned end-to-end by Nayaab Zameer.
